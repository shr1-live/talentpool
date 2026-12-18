using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using TalentPool.Api.Assist;
using Xunit;

namespace TalentPool.Tests;

public class AssistAutoBackfillTests
{
    private sealed class FakeDelay : IAssistDelay
    {
        public List<TimeSpan> Waits { get; } = new();
        public Task Delay(TimeSpan time, CancellationToken ct) { ct.ThrowIfCancellationRequested(); Waits.Add(time); return Task.CompletedTask; }
    }

    private sealed class FakeSync(bool enabled, Func<int, bool> healthy) : IAssistSync
    {
        public int HealthCalls, BackfillCalls;
        public bool ThrowOnBackfill;
        public bool Enabled => enabled;
        public AssistBackfillInfo? LastBackfill => null;
        public void QueueProfile(Guid profileId, string? resumeText = null) { }
        public bool QueueBackfill() => false;
        public Task<bool> CheckHealthAsync(CancellationToken ct) => Task.FromResult(healthy(++HealthCalls));
        public Task<(int Done, int Failed)> BackfillAsync(CancellationToken ct)
        {
            BackfillCalls++;
            if (ThrowOnBackfill) throw new InvalidOperationException("boom");
            return Task.FromResult((3, 1));
        }
    }

    private sealed class CapturingLogger : ILogger<AssistAutoBackfill>
    {
        public List<string> Lines { get; } = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => Lines.Add(formatter(state, exception));
    }

    private static AssistAutoBackfill Make(FakeSync sync, FakeDelay delay, bool auto = true, CapturingLogger? log = null) =>
        new(Options.Create(new AssistOptions { AutoBackfill = auto }), sync, delay, log ?? new CapturingLogger());

    [Fact]
    public async Task Runs_the_backfill_once_after_the_startup_wait()
    {
        var sync = new FakeSync(true, _ => true);
        var delay = new FakeDelay();
        await Make(sync, delay).RunAsync(CancellationToken.None);
        Assert.Equal(1, sync.BackfillCalls);
        Assert.Equal(new[] { AssistAutoBackfill.StartupDelay }, delay.Waits);
    }

    [Fact]
    public async Task Waits_for_a_sleeping_atlas_then_runs()
    {
        var sync = new FakeSync(true, n => n >= 3);
        var delay = new FakeDelay();
        await Make(sync, delay).RunAsync(CancellationToken.None);
        Assert.Equal(3, sync.HealthCalls);
        Assert.Equal(1, sync.BackfillCalls);
        Assert.Equal(3, delay.Waits.Count);
    }

    [Fact]
    public async Task A_dead_atlas_is_retried_a_bounded_number_of_times_and_does_not_throw()
    {
        var sync = new FakeSync(true, _ => false);
        var delay = new FakeDelay();
        await Make(sync, delay).RunAsync(CancellationToken.None);
        Assert.Equal(AssistAutoBackfill.RetryDelays.Length + 1, sync.HealthCalls);
        Assert.Equal(0, sync.BackfillCalls);
        Assert.True(delay.Waits.Skip(1).Aggregate(TimeSpan.Zero, (a, b) => a + b) <= TimeSpan.FromMinutes(4));
    }

    [Fact]
    public async Task A_failing_backfill_does_not_throw()
    {
        var sync = new FakeSync(true, _ => true) { ThrowOnBackfill = true };
        await Make(sync, new FakeDelay()).RunAsync(CancellationToken.None);
        Assert.Equal(1, sync.BackfillCalls);
    }

    [Fact]
    public async Task Does_nothing_when_the_assistant_is_off_or_auto_backfill_is_false()
    {
        foreach (var (enabled, auto) in new[] { (false, true), (true, false) })
        {
            var sync = new FakeSync(enabled, _ => true);
            var delay = new FakeDelay();
            var svc = Make(sync, delay, auto);
            await svc.StartAsync(CancellationToken.None);
            await (svc.ExecuteTask ?? Task.CompletedTask);
            await svc.StopAsync(CancellationToken.None);
            Assert.Equal(0, sync.HealthCalls);
            Assert.Equal(0, sync.BackfillCalls);
            Assert.Empty(delay.Waits);
        }
    }

    [Fact]
    public async Task Start_returns_at_once_and_the_work_runs_in_the_background()
    {
        var sync = new FakeSync(true, _ => true);
        var svc = Make(sync, new FakeDelay());
        await svc.StartAsync(CancellationToken.None);
        for (var i = 0; i < 100 && sync.BackfillCalls == 0; i++) await Task.Delay(20);
        await svc.StopAsync(CancellationToken.None);
        Assert.Equal(1, sync.BackfillCalls);
    }

    [Fact]
    public async Task Cancellation_stops_it_quietly()
    {
        var sync = new FakeSync(true, _ => true);
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Make(sync, new FakeDelay()).RunAsync(cts.Token);
        Assert.Equal(0, sync.BackfillCalls);
    }

    [Fact]
    public async Task Logs_hold_counts_and_no_resume_text()
    {
        var log = new CapturingLogger();
        await Make(new FakeSync(true, _ => true), new FakeDelay(), log: log).RunAsync(CancellationToken.None);
        Assert.Contains(log.Lines, l => l.Contains("3 pushed, 1 failed"));
        Assert.DoesNotContain(log.Lines, l => l.Contains("SECRET-RESUME"));
    }

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<string> Paths { get; } = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        { Paths.Add(req.Method + " " + req.RequestUri!.AbsolutePath); return Task.FromResult(respond(req)); }
    }

    private sealed class Factory(HttpMessageHandler h) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(h, disposeHandler: false);
    }

    private static AssistSync RealSync(HttpMessageHandler h)
    {
        var o = AssistTestKit.Options();
        return new AssistSync(Options.Create(o), AssistTestKit.Tokens(o), new Factory(h),
            new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), new CapturingLoggerSync());
    }

    private sealed class CapturingLoggerSync : ILogger<AssistSync>
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) { }
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, true)]
    [InlineData(HttpStatusCode.NotFound, true)]
    [InlineData(HttpStatusCode.ServiceUnavailable, false)]
    public async Task Health_check_calls_the_health_route_and_reads_the_status(HttpStatusCode code, bool expected)
    {
        var h = new Handler(_ => new HttpResponseMessage(code));
        Assert.Equal(expected, await RealSync(h).CheckHealthAsync(CancellationToken.None));
        Assert.Equal(new[] { "GET /v1/assist/health" }, h.Paths);
    }

    [Fact]
    public async Task Health_check_survives_a_network_error()
    {
        var h = new Handler(_ => throw new HttpRequestException("down"));
        Assert.False(await RealSync(h).CheckHealthAsync(CancellationToken.None));
    }
}
