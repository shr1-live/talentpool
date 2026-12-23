using System.Net;
using System.Net.Http.Headers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TalentPool.Api.Assist;
using TalentPool.Api.Data;
using TalentPool.Api.Domain;
using Xunit;

namespace TalentPool.Tests;

public class AssistSyncTests
{
    private sealed class Recorder(Func<HttpRequestMessage, HttpResponseMessage>? respond = null) : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Path, string? Auth, string? Body)> Calls { get; } = new();
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            Calls.Add((req.Method, req.RequestUri!.AbsolutePath, req.Headers.Authorization?.Parameter, req.Content is null ? null : await req.Content.ReadAsStringAsync(ct)));
            return respond?.Invoke(req) ?? new HttpResponseMessage(req.Method == HttpMethod.Delete ? HttpStatusCode.NoContent : HttpStatusCode.OK);
        }
    }

    private sealed class Factory(HttpMessageHandler h) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(h, disposeHandler: false);
    }

    private sealed class CapturingLogger<T> : ILogger<T>
    {
        public List<string> Lines { get; } = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => Lines.Add(formatter(state, exception) + (exception?.ToString() ?? ""));
    }

    private static (AssistSync Sync, CapturingLogger<AssistSync> Log) Make(HttpMessageHandler handler, IServiceProvider? services = null, int retryDelay = 0)
    {
        var o = AssistTestKit.Options();
        o.RetryDelaySeconds = retryDelay;
        var log = new CapturingLogger<AssistSync>();
        var sc = services ?? new ServiceCollection().BuildServiceProvider();
        var sync = new AssistSync(Options.Create(o), AssistTestKit.Tokens(o), new Factory(handler), sc.GetRequiredService<IServiceScopeFactory>(), log);
        return (sync, log);
    }

    private const string SecretText = "SECRET-RESUME-LINE built a payments platform";

    private static Profile Person(Guid id, string role = Roles.Candidate, bool active = true) => new()
    {
        Id = id, FullName = "Ann Lee", Email = "ann@x.test", Role = role, Active = active, Title = "Engineer", YearsExperience = 4, ResumePath = "local:p/file.txt", ResumeFileName = "file.txt",
    };

    [Fact]
    public async Task Push_sends_an_idempotent_put_with_an_ingest_token_and_a_label()
    {
        var h = new Recorder();
        var (sync, _) = Make(h);
        var id = Guid.NewGuid();
        var ok = await sync.PushAsync(new AssistDocument("resume-sales-abc", "Resume of Ann", "hello", "sales-real"), CancellationToken.None);
        Assert.True(ok);
        var call = Assert.Single(h.Calls);
        Assert.Equal(HttpMethod.Put, call.Method);
        Assert.Equal("/v1/assist/documents/resume-sales-abc", call.Path);
        Assert.Contains("\"visibility\":\"label\"", call.Body);
        Assert.Contains("\"label\":\"sales-real\"", call.Body);
        var p = AssistTestKit.Payload(call.Auth!);
        Assert.Equal("ingest", p.GetProperty("scope").GetString());
        Assert.Equal(0, p.GetProperty("labels").GetArrayLength());
        _ = id;
    }

    [Fact]
    public async Task Atlas_down_or_failing_never_throws()
    {
        var (down, log1) = Make(new Recorder(_ => throw new HttpRequestException("connection refused")));
        Assert.False(await down.PushAsync(new AssistDocument("resume-x", "t", SecretText, "p-x"), CancellationToken.None));
        Assert.False(await down.DeleteAsync("resume-x", CancellationToken.None));

        var (bad, log2) = Make(new Recorder(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError)));
        Assert.False(await bad.PushAsync(new AssistDocument("resume-x", "t", SecretText, "p-x"), CancellationToken.None));
        Assert.All(log1.Lines.Concat(log2.Lines), l => Assert.DoesNotContain("SECRET-RESUME", l));
        Assert.NotEmpty(log1.Lines);
        Assert.Contains(log2.Lines, l => l.Contains("resume-x") && l.Contains("500"));
    }

    [Fact]
    public async Task A_busy_429_is_retried_until_Atlas_accepts()
    {
        var n = 0;
        var h = new Recorder(_ => ++n < 3 ? new HttpResponseMessage(HttpStatusCode.TooManyRequests) : new HttpResponseMessage(HttpStatusCode.OK));
        var (sync, log) = Make(h, retryDelay: 0);
        Assert.True(await sync.PushAsync(new AssistDocument("resume-x", "t", "x", "p-x"), CancellationToken.None));
        Assert.Equal(3, h.Calls.Count);
        Assert.Contains(log.Lines, l => l.Contains("429"));
    }

    [Fact]
    public async Task A_push_that_stays_busy_gives_up_after_the_retries_and_never_throws()
    {
        var h = new Recorder(_ => new HttpResponseMessage(HttpStatusCode.TooManyRequests));
        var (sync, _) = Make(h, retryDelay: 0);
        Assert.False(await sync.PushAsync(new AssistDocument("resume-x", "t", "x", "p-x"), CancellationToken.None));
        Assert.Equal(4, h.Calls.Count); // the first try plus 3 retries
    }

    [Fact]
    public async Task A_client_error_is_not_retried()
    {
        var h = new Recorder(_ => new HttpResponseMessage(HttpStatusCode.Forbidden));
        var (sync, _) = Make(h, retryDelay: 0);
        Assert.False(await sync.PushAsync(new AssistDocument("resume-x", "t", "x", "p-x"), CancellationToken.None));
        Assert.Single(h.Calls);
    }

    [Fact]
    public async Task Timeout_is_not_a_crash()
    {
        var o = AssistTestKit.Options();
        o.SyncTimeoutSeconds = 1;
        o.RetryAttempts = 0;
        var slow = new Recorder();
        var handler = new DelegatingSlow();
        var sync = new AssistSync(Options.Create(o), AssistTestKit.Tokens(o), new Factory(handler), new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), new CapturingLogger<AssistSync>());
        Assert.False(await sync.PushAsync(new AssistDocument("resume-x", "t", "x", "p-x"), CancellationToken.None));
        _ = slow;
    }

    private sealed class DelegatingSlow : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            await Task.Delay(TimeSpan.FromSeconds(30), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task Delete_removes_both_documents_and_a_missing_one_is_fine()
    {
        var h = new Recorder(r => new HttpResponseMessage(r.RequestUri!.AbsolutePath.Contains("sales") ? HttpStatusCode.NotFound : HttpStatusCode.NoContent));
        var (sync, _) = Make(h);
        var id = Guid.NewGuid();
        await sync.DeleteProfileAsync(id, CancellationToken.None);
        Assert.Equal(2, h.Calls.Count);
        Assert.All(h.Calls, c => Assert.Equal(HttpMethod.Delete, c.Method));
        Assert.Contains(h.Calls, c => c.Path.EndsWith("/resume-" + id.ToString("N")));
        Assert.Contains(h.Calls, c => c.Path.EndsWith("/resume-sales-" + id.ToString("N")));
    }

    [Fact]
    public void Build_makes_an_own_document_and_a_sales_document_for_a_candidate_only()
    {
        var id = Guid.NewGuid();
        var docs = AssistSync.Build(Person(id), "I built things");
        Assert.Equal(2, docs.Count);
        Assert.Equal(AssistLabels.Own(id), docs.Single(d => d.ExternalId == AssistLabels.OwnDocumentId(id)).Label);
        Assert.Equal("sales-real", docs.Single(d => d.ExternalId == AssistLabels.SalesDocumentId(id)).Label);
        Assert.Contains("Candidate: Ann Lee", docs[0].Text);
        Assert.Contains("I built things", docs[0].Text);
        Assert.Single(AssistSync.Build(Person(id, Roles.Sales), "x"));
    }

    private sealed class FakeEnv(string root) : Microsoft.AspNetCore.Hosting.IWebHostEnvironment
    {
        public string WebRootPath { get; set; } = root;
        public Microsoft.Extensions.FileProviders.IFileProvider WebRootFileProvider { get; set; } = new Microsoft.Extensions.FileProviders.NullFileProvider();
        public string ApplicationName { get; set; } = "test";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = new Microsoft.Extensions.FileProviders.NullFileProvider();
        public string ContentRootPath { get; set; } = root;
        public string EnvironmentName { get; set; } = "Test";
    }

    private static ServiceProvider Db(out string dbName, params Profile[] people)
    {
        var name = dbName = Guid.NewGuid().ToString();
        var root = Path.Combine(Path.GetTempPath(), "tp-assist-" + name);
        Directory.CreateDirectory(Path.Combine(root, "uploads", "p"));
        File.WriteAllText(Path.Combine(root, "uploads", "p", "file.txt"), SecretText);
        var sp = new ServiceCollection().AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(name))
            .AddSingleton<Microsoft.AspNetCore.Hosting.IWebHostEnvironment>(new FakeEnv(root))
            .AddSingleton<IOptions<TalentPool.Api.Auth.SupabaseOptions>>(Options.Create(new TalentPool.Api.Auth.SupabaseOptions()))
            .AddSingleton<IHttpClientFactory>(new Factory(new Recorder()))
            .AddLogging().AddDataProtection().Services.AddHttpContextAccessor().AddScoped<TalentPool.Api.Services.ResumeService>().BuildServiceProvider();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Profiles.AddRange(people);
        db.SaveChanges();
        return sp;
    }

    [Fact]
    public async Task Sync_profile_pushes_both_documents_and_keeps_resume_text_out_of_logs()
    {
        var id = Guid.NewGuid();
        var sp = Db(out _, Person(id));
        var h = new Recorder();
        var (sync, log) = Make(h, sp);
        await sync.SyncProfileAsync(id, SecretText, CancellationToken.None);
        Assert.Equal(2, h.Calls.Count(c => c.Method == HttpMethod.Put));
        Assert.All(h.Calls, c => Assert.Contains(SecretText, c.Body));
        Assert.All(log.Lines, l => Assert.DoesNotContain("SECRET-RESUME", l));

        var failing = new Recorder(_ => new HttpResponseMessage(HttpStatusCode.BadGateway));
        var (sync2, log2) = Make(failing, sp);
        await sync2.SyncProfileAsync(id, SecretText, CancellationToken.None);
        Assert.NotEmpty(log2.Lines);
        Assert.All(log2.Lines, l => Assert.DoesNotContain("SECRET-RESUME", l));
        Assert.Contains(log2.Lines, l => l.Contains("resume-" + id.ToString("N")));
    }

    [Fact]
    public async Task Sync_profile_deletes_when_the_person_is_turned_off()
    {
        var id = Guid.NewGuid();
        var sp = Db(out _, Person(id, active: false));
        var h = new Recorder();
        var (sync, _) = Make(h, sp);
        await sync.SyncProfileAsync(id, SecretText, CancellationToken.None);
        Assert.Equal(2, h.Calls.Count);
        Assert.All(h.Calls, c => Assert.Equal(HttpMethod.Delete, c.Method));
    }

    [Fact]
    public async Task A_person_who_stops_being_a_candidate_loses_the_sales_document()
    {
        var id = Guid.NewGuid();
        var sp = Db(out _, Person(id, Roles.Sales));
        var h = new Recorder();
        var (sync, _) = Make(h, sp);
        await sync.SyncProfileAsync(id, "x", CancellationToken.None);
        Assert.Single(h.Calls, c => c.Method == HttpMethod.Put);
        Assert.Single(h.Calls, c => c.Method == HttpMethod.Delete && c.Path.Contains("resume-sales-"));
    }

    [Fact]
    public void Queueing_does_nothing_when_the_assistant_is_off()
    {
        var o = new AssistOptions();
        var sync = new AssistSync(Options.Create(o), AssistTestKit.Tokens(o), new Factory(new Recorder()), new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), new CapturingLogger<AssistSync>());
        sync.QueueProfile(Guid.NewGuid(), "x");
        Assert.False(sync.QueueBackfill());
        Assert.False(sync.Enabled);
    }

    [Fact]
    public async Task Backfill_pushes_every_active_person_with_a_resume_and_reports_failures()
    {
        var a = Guid.NewGuid(); var b = Guid.NewGuid();
        var noFile = Person(Guid.NewGuid()); noFile.ResumePath = null;
        var missing = Person(Guid.NewGuid()); missing.ResumePath = "local:p/gone.txt";
        var sp = Db(out _, Person(a), Person(b), noFile, missing, Person(Guid.NewGuid(), active: false));
        var h = new Recorder();
        var (sync, _) = Make(h, sp);
        var (done, failed) = await sync.BackfillAsync(CancellationToken.None);
        Assert.Equal(2, done);
        Assert.Equal(1, failed); // the person whose stored file is gone
        Assert.Equal(4, h.Calls.Count(c => c.Method == HttpMethod.Put));
        Assert.All(h.Calls, c => Assert.Contains(SecretText, c.Body));
    }
}
