using Microsoft.Extensions.Options;

namespace TalentPool.Api.Assist;

/// <summary>Waiting, behind an interface so tests do not sleep.</summary>
public interface IAssistDelay
{
    Task Delay(TimeSpan time, CancellationToken ct);
}

public sealed class AssistDelay : IAssistDelay
{
    public Task Delay(TimeSpan time, CancellationToken ct) => Task.Delay(time, ct);
}

/// <summary>
/// Sends every existing resume to Atlas once after each start, so nobody has to call the backfill by hand.
/// Waits for the free-tier server and database to warm up, wakes Atlas with its health route (a free Atlas can take
/// about a minute to wake), then runs the idempotent backfill. Never throws and never blocks startup. A restart
/// pushes everything again, which is safe: pushes are upserts and Atlas does not re-embed unchanged text.
/// Off when Assist is off or Assist:AutoBackfill is false. The per-process "ran once" rule is that this runs once per start.
/// </summary>
public sealed class AssistAutoBackfill(IOptions<AssistOptions> options, IAssistSync sync, IAssistDelay delay, ILogger<AssistAutoBackfill> log) : BackgroundService
{
    public static readonly TimeSpan StartupDelay = TimeSpan.FromSeconds(45);
    public static readonly TimeSpan[] RetryDelays = [TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(20), TimeSpan.FromSeconds(40), TimeSpan.FromSeconds(60), TimeSpan.FromSeconds(60)];

    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!sync.Enabled || !options.Value.AutoBackfill) return Task.CompletedTask;
        return Task.Run(() => RunAsync(stoppingToken), CancellationToken.None);
    }

    public async Task RunAsync(CancellationToken ct)
    {
        try
        {
            await delay.Delay(StartupDelay, ct);
            var awake = await sync.CheckHealthAsync(ct);
            for (var i = 0; !awake && i < RetryDelays.Length; i++)
            {
                await delay.Delay(RetryDelays[i], ct);
                awake = await sync.CheckHealthAsync(ct);
            }
            if (!awake)
            {
                log.LogWarning("Atlas auto backfill skipped: Atlas did not answer. Use the admin button to send resumes later");
                return;
            }
            var (done, failed) = await sync.BackfillAsync(ct);
            log.LogInformation("Atlas auto backfill done: {Done} pushed, {Failed} failed", done, failed);
        }
        catch (OperationCanceledException) { }
        catch (Exception e)
        {
            log.LogWarning("Atlas auto backfill stopped: {Error}", e.GetType().Name);
        }
    }
}
