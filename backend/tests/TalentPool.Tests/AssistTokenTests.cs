using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using TalentPool.Api.Assist;
using TalentPool.Api.Domain;
using Xunit;

namespace TalentPool.Tests;

internal static class AssistTestKit
{
    // Exported once: an RSA instance is not safe to share between parallel tests.
    public static readonly string Pem;
    public static readonly byte[] PublicKey;
    static AssistTestKit() { using var k = RSA.Create(2048); Pem = k.ExportPkcs8PrivateKeyPem(); PublicKey = k.ExportRSAPublicKey(); }

    public static AssistOptions Options(string? pem = null, string baseUrl = "https://atlas.test") =>
        new() { BaseUrl = baseUrl, TenantId = "talentpool", PrivateKeyPem = pem ?? Pem };

    public static AssistTokenService Tokens(AssistOptions? o = null) => new(Microsoft.Extensions.Options.Options.Create(o ?? Options()));

    public static byte[] FromB64(string s) => Convert.FromBase64String(s.Replace('-', '+').Replace('_', '/').PadRight((s.Length + 3) / 4 * 4, '='));

    public static JsonElement Payload(string jwt) => JsonDocument.Parse(FromB64(jwt.Split('.')[1])).RootElement.Clone();

    public static bool Verify(string jwt, RSA publicKey)
    {
        var parts = jwt.Split('.');
        return publicKey.VerifyData(Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]), FromB64(parts[2]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    }
}

public class AssistTokenTests
{
    private static readonly Guid Ann = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid Bob = Guid.Parse("22222222-2222-2222-2222-222222222222");
    private static readonly DateTimeOffset Now = new(2026, 12, 18, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Token_has_the_contract_claims_and_expires_within_ten_minutes()
    {
        using var svc = AssistTestKit.Tokens();
        var (jwt, exp) = svc.Mint(AssistTokenService.Subject(Ann), AssistLabels.ForUser(Roles.Candidate, false, Ann), "ask", Now);
        var p = AssistTestKit.Payload(jwt);
        Assert.Equal("talentpool", p.GetProperty("iss").GetString());
        Assert.Equal("atlas-assist", p.GetProperty("aud").GetString());
        Assert.Equal(Ann.ToString("N"), p.GetProperty("sub").GetString());
        Assert.Equal("ask", p.GetProperty("scope").GetString());
        Assert.Equal(Now.ToUnixTimeSeconds(), p.GetProperty("iat").GetInt64());
        var life = p.GetProperty("exp").GetInt64() - p.GetProperty("iat").GetInt64();
        Assert.InRange(life, 1, 600);
        Assert.Equal(Now.AddMinutes(5), exp);
        Assert.Matches("^[A-Za-z0-9_-]{1,64}$", p.GetProperty("sub").GetString()!);
        var header = JsonDocument.Parse(AssistTestKit.FromB64(jwt.Split('.')[0])).RootElement;
        Assert.Equal("RS256", header.GetProperty("alg").GetString());
    }

    [Fact]
    public void Token_verifies_with_the_public_key_and_a_tampered_one_does_not()
    {
        using var svc = AssistTestKit.Tokens();
        var (jwt, _) = svc.Mint("someone", new[] { "sales-real" }, "ask", Now);
        using var pub = RSA.Create();
        pub.ImportRSAPublicKey(AssistTestKit.PublicKey, out _);
        Assert.True(AssistTestKit.Verify(jwt, pub));

        // swap the labels for another person's label and keep the old signature
        var parts = jwt.Split('.');
        var forged = Encoding.UTF8.GetString(AssistTestKit.FromB64(parts[1])).Replace("sales-real", "p-" + Bob.ToString("N"));
        var tampered = parts[0] + "." + Convert.ToBase64String(Encoding.UTF8.GetBytes(forged)).TrimEnd('=').Replace('+', '-').Replace('/', '_') + "." + parts[2];
        Assert.False(AssistTestKit.Verify(tampered, pub));

        using var other = RSA.Create(2048);
        Assert.False(AssistTestKit.Verify(jwt, other));
    }

    [Fact]
    public void Candidate_token_carries_only_their_own_label()
    {
        using var svc = AssistTestKit.Tokens();
        var (jwt, _) = svc.Mint(AssistTokenService.Subject(Ann), AssistLabels.ForUser(Roles.Candidate, false, Ann), "ask", Now);
        var labels = AssistTestKit.Payload(jwt).GetProperty("labels").EnumerateArray().Select(l => l.GetString()!).ToArray();
        Assert.Equal(new[] { "p-" + Ann.ToString("N") }, labels);
        Assert.DoesNotContain("p-" + Bob.ToString("N"), labels);
        Assert.DoesNotContain(AssistLabels.SalesReal, labels);
        Assert.DoesNotContain(AssistLabels.SalesDemo, labels);
    }

    [Theory]
    [InlineData(Roles.Sales, false, "sales-real")]
    [InlineData(Roles.Manager, false, "sales-real")]
    [InlineData(Roles.Admin, false, "sales-real")]
    [InlineData(Roles.Sales, true, "sales-demo")]
    public void Sales_manager_and_admin_get_one_role_label(string role, bool demo, string expected)
    {
        Assert.Equal(new[] { expected }, AssistLabels.ForUser(role, demo, Ann));
    }

    [Fact]
    public void Labels_and_subjects_follow_the_atlas_patterns()
    {
        foreach (var l in AssistLabels.ForUser(Roles.Candidate, false, Ann).Concat(new[] { AssistLabels.SalesReal, AssistLabels.SalesDemo }))
            Assert.True(AssistTokenService.ValidLabel(l), l);
        Assert.False(AssistTokenService.ValidLabel("Has Space"));
        Assert.False(AssistTokenService.ValidLabel(new string('a', 41)));
        Assert.True(AssistTokenService.ValidSubject(AssistTokenService.Subject(Ann)));
    }

    [Fact]
    public void Mint_refuses_bad_input()
    {
        using var svc = AssistTestKit.Tokens();
        Assert.Throws<ArgumentException>(() => svc.Mint("bad subject!", Array.Empty<string>(), "ask"));
        Assert.Throws<ArgumentException>(() => svc.Mint("ok", new[] { "UPPER" }, "ask"));
        Assert.Throws<ArgumentException>(() => svc.Mint("ok", Enumerable.Range(0, 51).Select(i => "l" + i).ToArray(), "ask"));
        Assert.Throws<ArgumentException>(() => svc.Mint("ok", Array.Empty<string>(), "admin"));
    }

    [Fact]
    public void Service_is_off_without_settings_or_with_a_bad_key()
    {
        Assert.False(AssistTestKit.Tokens(new AssistOptions()).Enabled);
        Assert.False(AssistTestKit.Tokens(new AssistOptions { BaseUrl = "https://a.test", PrivateKeyPem = "not a key" }).Enabled);
        Assert.False(AssistTestKit.Tokens(new AssistOptions { BaseUrl = "https://a.test", TenantId = "", PrivateKeyPem = AssistTestKit.Pem }).Enabled);
        Assert.Throws<InvalidOperationException>(() => AssistTestKit.Tokens(new AssistOptions()).Mint("x", Array.Empty<string>(), "ask"));
    }

    [Fact]
    public void Key_given_with_literal_backslash_n_still_works()
    {
        var oneLine = AssistTestKit.Pem.Replace("\r\n", "\\n").Replace("\n", "\\n");
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options(oneLine));
        Assert.True(svc.Enabled);
    }
}

/// <summary>
/// The label scheme, proved over a model of the data: every resume becomes the documents AssistLabels says, every person gets
/// the token labels AssistLabels says, and Atlas's rule (a label document is readable only by a token holding its label)
/// decides who reads what.
/// </summary>
public class AssistLabelProofTests
{
    private sealed record Person(Guid Id, string Role, bool Demo);

    private static readonly Person[] People =
    {
        new(Guid.NewGuid(), Roles.Candidate, false), new(Guid.NewGuid(), Roles.Candidate, false), new(Guid.NewGuid(), Roles.Candidate, false),
        new(Guid.NewGuid(), Roles.Candidate, true), new(Guid.NewGuid(), Roles.Candidate, true),
        new(Guid.NewGuid(), Roles.Sales, false), new(Guid.NewGuid(), Roles.Manager, false), new(Guid.NewGuid(), Roles.Admin, false),
        new(Guid.NewGuid(), Roles.Sales, true), new(Guid.NewGuid(), Roles.Admin, true),
    };

    // (owner, external id, label) for every document that would exist
    private static IEnumerable<(Person Owner, string Id, string Label)> AllDocs() =>
        People.SelectMany(p => AssistLabels.DocumentsFor(p.Role, p.Demo, p.Id).Select(d => (p, d.ExternalId, d.Label)));

    [Fact]
    public void A_candidate_reads_exactly_their_own_resume_and_nothing_of_anyone_elses()
    {
        foreach (var me in People.Where(p => p.Role == Roles.Candidate))
        {
            var labels = AssistLabels.ForUser(me.Role, me.Demo, me.Id);
            var readable = AllDocs().Where(d => AssistLabels.CanRead(labels, d.Label)).ToList();
            Assert.Single(readable);
            Assert.Equal(me.Id, readable[0].Owner.Id);
            Assert.Equal(AssistLabels.OwnDocumentId(me.Id), readable[0].Id);
        }
    }

    [Fact]
    public void Sales_manager_and_admin_read_exactly_the_candidate_resumes_in_their_data_set()
    {
        foreach (var me in People.Where(p => p.Role != Roles.Candidate))
        {
            var labels = AssistLabels.ForUser(me.Role, me.Demo, me.Id);
            var readableOwners = AllDocs().Where(d => AssistLabels.CanRead(labels, d.Label)).Select(d => d.Owner.Id).OrderBy(x => x).ToList();
            var expected = People.Where(p => p.Role == Roles.Candidate && p.Demo == me.Demo).Select(p => p.Id).OrderBy(x => x).ToList();
            Assert.Equal(expected, readableOwners);
            // never anyone's candidate-only document, never a non-candidate's resume
            Assert.All(AllDocs().Where(d => AssistLabels.CanRead(labels, d.Label)), d => Assert.StartsWith("resume-sales-", d.Id));
        }
    }

    [Fact]
    public void Sales_token_size_does_not_grow_with_the_pool()
    {
        var many = Enumerable.Range(0, 5000).Select(_ => Guid.NewGuid()).ToList();
        Assert.Single(AssistLabels.ForUser(Roles.Sales, false, Guid.NewGuid()));
        Assert.Equal(5000, many.SelectMany(id => AssistLabels.DocumentsFor(Roles.Candidate, false, id)).Select(d => d.ExternalId).Distinct().Count() / 2);
    }

    [Fact]
    public void A_non_candidate_has_no_sales_visible_document()
    {
        var docs = AssistLabels.DocumentsFor(Roles.Sales, false, Guid.NewGuid());
        Assert.Single(docs);
        Assert.StartsWith("p-", docs[0].Label);
    }
}

public class AssistKeyPasteTests
{
    private static string Mangle(string name) => name switch
    {
        "literal-n" => AssistTestKit.Pem.Replace("\r", "").Replace("\n", "\\n"),
        "quoted" => "\"" + AssistTestKit.Pem.Replace("\r", "").Replace("\n", "\\n") + "\"",
        "spaces" => AssistTestKit.Pem.Replace("\r", "").Replace("\n", " "),
        "no-line-breaks-body" => "-----BEGIN PRIVATE KEY-----" + string.Concat(AssistTestKit.Pem.Split('\n').Skip(1).SkipLast(1).Select(l => l.Trim())) + "-----END PRIVATE KEY-----",
        "body-only" => string.Concat(AssistTestKit.Pem.Split('\n').Skip(1).SkipLast(1).Select(l => l.Trim())),
        "crlf-and-padding" => "\n  " + AssistTestKit.Pem.Replace("\n", "\r\n") + "  \n",
        _ => AssistTestKit.Pem,
    };

    [Theory]
    [InlineData("plain")]
    [InlineData("literal-n")]
    [InlineData("quoted")]
    [InlineData("spaces")]
    [InlineData("no-line-breaks-body")]
    [InlineData("body-only")]
    [InlineData("crlf-and-padding")]
    public void A_pasted_key_in_any_common_shape_still_signs_tokens(string shape)
    {
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options(Mangle(shape)));
        Assert.True(svc.Enabled);
        var (token, _) = svc.Mint("aaaa", new[] { "p-1" }, AssistTokenService.ScopeAsk);
        using var pub = RSA.Create(); pub.ImportRSAPublicKey(AssistTestKit.PublicKey, out _);
        Assert.True(AssistTestKit.Verify(token, pub));
    }

    [Fact]
    public void A_pkcs1_key_also_works()
    {
        using var k = RSA.Create(2048);
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options(k.ExportRSAPrivateKeyPem()));
        Assert.True(svc.Enabled);
    }

    [Theory]
    [InlineData("not a key at all")]
    [InlineData("-----BEGIN PRIVATE KEY-----AAAA-----END PRIVATE KEY-----")]
    public void Garbage_leaves_the_assistant_off_and_does_not_throw(string pem)
    {
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options(pem));
        Assert.False(svc.Enabled);
    }
}

public class AssistKeyDamageTests
{
    [Fact]
    public void Lost_dashes_and_header_text_still_work()
    {
        var body = string.Concat(AssistTestKit.Pem.Split('\n').Skip(1).SkipLast(1).Select(l => l.Trim()));
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options("BEGIN PRIVATE KEY " + body + " END PRIVATE KEY"));
        Assert.True(svc.Enabled);
    }

    [Fact]
    public void Describe_never_contains_the_key_text()
    {
        var shape = AssistTokenService.Describe(AssistTestKit.Pem);
        var body = AssistTestKit.Pem.Split('\n')[1].Trim();
        Assert.DoesNotContain(body, shape);
        Assert.Contains("hasBegin=True", shape);
    }

    [Fact]
    public void A_public_key_is_refused_with_a_clear_shape()
    {
        using var k = RSA.Create(2048);
        var pub = k.ExportSubjectPublicKeyInfoPem();
        using var svc = AssistTestKit.Tokens(AssistTestKit.Options(pub));
        Assert.False(svc.Enabled);
        Assert.Contains("PUBLIC?", AssistTokenService.Describe(pub));
    }
}
