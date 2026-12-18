using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using TalentPool.Api.Assist;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using Xunit;

namespace TalentPool.Tests;

/// <summary>Runs the real API in memory (demo sign-in header, in-memory database) to check who may call the assist endpoints.</summary>
public class AssistEndpointTests : IClassFixture<AssistEndpointTests.ApiFactory>
{
    public sealed class ApiFactory : WebApplicationFactory<Program>
    {
        public bool Configured { get; init; } = true;
        public Guid CandidateId { get; } = Guid.NewGuid();
        public Guid OtherId { get; } = Guid.NewGuid();
        private readonly string _db = Guid.NewGuid().ToString();

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("Auth:DemoMode", "true");
            builder.UseSetting("Jobs:Enabled", "false");
            if (Configured)
            {
                builder.UseSetting("Assist:AutoBackfill", "false");
                builder.UseSetting("Assist:BaseUrl", "http://127.0.0.1:9");
                builder.UseSetting("Assist:TenantId", "talentpool");
                builder.UseSetting("Assist:PrivateKeyPem", AssistTestKit.Pem);
            }
            builder.ConfigureServices(s =>
            {
                s.RemoveAll<DbContextOptions<AppDbContext>>();
                s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(_db));
                using var sp = s.BuildServiceProvider();
                using var scope = sp.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Profiles.AddRange(
                    new Profile { Id = CandidateId, IsDemo = true, Email = "cand@x.test", FullName = "Cand", Role = Roles.Candidate },
                    new Profile { Id = OtherId, IsDemo = true, Email = "other@x.test", FullName = "Other", Role = Roles.Candidate },
                    new Profile { Id = Guid.NewGuid(), IsDemo = true, Email = "sales@x.test", FullName = "Sam", Role = Roles.Sales },
                    new Profile { Id = Guid.NewGuid(), IsDemo = true, Email = "admin@x.test", FullName = "Ada", Role = Roles.Admin });
                db.SaveChanges();
            });
        }
    }

    private readonly ApiFactory _f;
    public AssistEndpointTests(ApiFactory f) => _f = f;

    private static HttpRequestMessage Req(HttpMethod m, string url, string? demoEmail)
    {
        var r = new HttpRequestMessage(m, url);
        if (demoEmail is not null) r.Headers.Add("X-Demo-Email", demoEmail);
        return r;
    }

    [Fact]
    public async Task Token_endpoint_needs_sign_in()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/token", null));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Candidate_token_has_only_their_own_label_and_never_one_from_the_request()
    {
        // a label in the query string is ignored: labels are derived on the server
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/token?labels=sales-demo&label=p-" + _f.OtherId.ToString("N"), "cand@x.test"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(json.GetProperty("enabled").GetBoolean());
        Assert.Equal("http://127.0.0.1:9", json.GetProperty("apiUrl").GetString());
        var p = AssistTestKit.Payload(json.GetProperty("token").GetString()!);
        Assert.Equal(new[] { "p-" + _f.CandidateId.ToString("N") }, p.GetProperty("labels").EnumerateArray().Select(l => l.GetString()).ToArray());
        Assert.Equal("ask", p.GetProperty("scope").GetString());
        using var pub = System.Security.Cryptography.RSA.Create();
        pub.ImportRSAPublicKey(AssistTestKit.PublicKey, out _);
        Assert.True(AssistTestKit.Verify(json.GetProperty("token").GetString()!, pub));
    }

    [Fact]
    public async Task Sales_token_has_the_role_label()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/token", "sales@x.test"));
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        var p = AssistTestKit.Payload(json.GetProperty("token").GetString()!);
        Assert.Equal(new[] { "sales-demo" }, p.GetProperty("labels").EnumerateArray().Select(l => l.GetString()).ToArray());
    }

    [Theory]
    [InlineData("cand@x.test")]
    [InlineData("sales@x.test")]
    public async Task Backfill_is_for_admins_only(string email)
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Post, "/api/assist/backfill", email));
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task Backfill_without_sign_in_is_refused()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Post, "/api/assist/backfill", null));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Theory]
    [InlineData("cand@x.test")]
    [InlineData("sales@x.test")]
    public async Task Status_is_for_admins_only(string email)
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/status", email));
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task Status_without_sign_in_is_refused()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/status", null));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Admin_status_has_the_agreed_shape()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Get, "/api/assist/status", "admin@x.test"));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(json.GetProperty("enabled").GetBoolean());
        Assert.False(json.GetProperty("atlasReachable").GetBoolean()); // nothing listens on port 9
        Assert.True(json.TryGetProperty("lastBackfill", out var last));
        Assert.True(last.ValueKind is JsonValueKind.Null or JsonValueKind.Object);
    }

    [Fact]
    public async Task Admin_can_start_a_backfill()
    {
        var res = await _f.CreateClient().SendAsync(Req(HttpMethod.Post, "/api/assist/backfill", "admin@x.test"));
        Assert.Equal(HttpStatusCode.Accepted, res.StatusCode);
    }
}

public class AssistDisabledEndpointTests : IClassFixture<AssistDisabledEndpointTests.OffFactory>
{
    public sealed class OffFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("Auth:DemoMode", "true");
            builder.UseSetting("Jobs:Enabled", "false");
            builder.UseSetting("Assist:BaseUrl", "");
            builder.ConfigureServices(s =>
            {
                s.RemoveAll<DbContextOptions<AppDbContext>>();
                var name = Guid.NewGuid().ToString();
                s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(name));
                using var sp = s.BuildServiceProvider();
                using var scope = sp.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Profiles.AddRange(
                    new Profile { Id = Guid.NewGuid(), IsDemo = true, Email = "cand@x.test", FullName = "Cand", Role = Roles.Candidate },
                    new Profile { Id = Guid.NewGuid(), IsDemo = true, Email = "admin@x.test", FullName = "Ada", Role = Roles.Admin });
                db.SaveChanges();
            });
        }
    }

    private readonly OffFactory _f;
    public AssistDisabledEndpointTests(OffFactory f) => _f = f;

    [Fact]
    public async Task Token_endpoint_says_disabled_and_hands_out_no_token()
    {
        var req = new HttpRequestMessage(HttpMethod.Get, "/api/assist/token");
        req.Headers.Add("X-Demo-Email", "cand@x.test");
        var res = await _f.CreateClient().SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var json = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(json.GetProperty("enabled").GetBoolean());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("token").ValueKind);
    }

    [Fact]
    public async Task Status_says_off_and_does_not_call_atlas_when_not_set_up()
    {
        var req = new HttpRequestMessage(HttpMethod.Get, "/api/assist/status");
        req.Headers.Add("X-Demo-Email", "admin@x.test");
        var json = await (await _f.CreateClient().SendAsync(req)).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(json.GetProperty("enabled").GetBoolean());
        Assert.False(json.GetProperty("atlasReachable").GetBoolean());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("lastBackfill").ValueKind);
    }

    [Fact]
    public async Task Backfill_answers_409_when_not_set_up()
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/assist/backfill");
        req.Headers.Add("X-Demo-Email", "admin@x.test");
        Assert.Equal(HttpStatusCode.Conflict, (await _f.CreateClient().SendAsync(req)).StatusCode);
    }
}
