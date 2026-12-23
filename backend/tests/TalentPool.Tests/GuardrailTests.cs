using System.Text;
using TalentPool.Api.Auth;
using TalentPool.Api.Domain;
using TalentPool.Api.Services;
using Xunit;

namespace TalentPool.Tests;

/// <summary>Rules that keep people out of places they should not be, and numbers that must agree with each other.</summary>
public class GuardrailTests
{
    [Theory]
    [InlineData("https://talentpool-alpha.vercel.app", true)]
    [InlineData("https://TALENTPOOL-alpha.vercel.app", true)]
    [InlineData("https://preview.example.com", true)]
    [InlineData("http://preview.example.com", false)]
    [InlineData("https://someone-else.vercel.app", false)]
    [InlineData("https://badexample.com", false)]
    [InlineData("null", false)]
    [InlineData("not a url", false)]
    [InlineData("", false)]
    public void Only_listed_origins_may_call_the_api(string origin, bool allowed) =>
        Assert.Equal(allowed, OriginRules.Allows(new[] { "https://talentpool-alpha.vercel.app", "*.example.com" }, origin));

    [Theory]
    [InlineData("sales", "sales")]
    [InlineData("manager", "manager")]
    [InlineData("admin", null)]
    [InlineData("candidate", null)]
    public void A_role_in_sign_up_metadata_is_only_a_request(string asked, string? recorded) =>
        Assert.Equal(recorded, CurrentUser.ReadMetadata($"{{\"role\":\"{asked}\",\"full_name\":\"A B\"}}").RequestedRole);

    [Fact]
    public void Damaged_metadata_gives_no_role() => Assert.Equal(null, CurrentUser.ReadMetadata("{oops").RequestedRole);

    [Fact]
    public void Uploads_are_checked_by_content_not_by_name()
    {
        Assert.True(ResumeService.LooksLike(Encoding.ASCII.GetBytes("%PDF-1.7 ..."), "cv.pdf"));
        Assert.True(ResumeService.LooksLike(new byte[] { 0x50, 0x4B, 3, 4, 20 }, "cv.docx"));
        Assert.True(ResumeService.LooksLike(Encoding.UTF8.GetBytes("Jürgen, .NET lead"), "cv.txt"));
        Assert.False(ResumeService.LooksLike(Encoding.ASCII.GetBytes("MZ this is a program"), "cv.pdf"));
        Assert.False(ResumeService.LooksLike(Encoding.ASCII.GetBytes("%PDF-1.7"), "cv.docx"));
        Assert.False(ResumeService.LooksLike(new byte[] { 1, 0, 2 }, "cv.txt"));
        Assert.False(ResumeService.LooksLike(Array.Empty<byte>(), "cv.pdf"));
    }

    [Theory]
    [InlineData("30d", 5)]
    [InlineData("90d", 9)]
    [InlineData("12m", 12)]
    public void Chart_bars_cover_the_period_with_no_gap_or_overlap(string period, int count)
    {
        foreach (var now in new[] { new DateTimeOffset(2026, 12, 23, 10, 31, 0, TimeSpan.Zero), new DateTimeOffset(2028, 2, 29, 0, 0, 0, TimeSpan.Zero), new DateTimeOffset(2027, 3, 31, 23, 59, 59, TimeSpan.Zero) })
        {
            var (from, prev, buckets) = DashboardService.Window(period, now);
            Assert.Equal(count, buckets.Length);
            Assert.Equal(from, buckets[0].From);
            Assert.Equal(now, buckets[^1].To);
            for (var i = 1; i < buckets.Length; i++) Assert.Equal(buckets[i - 1].To, buckets[i].From);
            Assert.True(prev < from, "there is a period before to compare with");
        }
    }
}
