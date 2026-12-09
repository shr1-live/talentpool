using TalentPool.Api.Domain;
using TalentPool.Api.Services;
using Xunit;

namespace TalentPool.Tests;

public class FormatsTests
{
    private static Interview Iv(int sequence = 0) => new()
    {
        Id = Guid.Parse("22222222-0000-0000-0000-000000000001"), Title = "Tech round",
        StartsAt = new DateTimeOffset(2026, 12, 10, 5, 30, 0, TimeSpan.Zero), DurationMinutes = 60, IcalSequence = sequence,
        MeetingUrl = "https://teams.microsoft.com/l/meetup-join/abc",
    };

    [Fact]
    public void Calendar_invite_has_utc_times_uid_and_attendee()
    {
        var ics = Ics.For(Iv(), "Interview: .NET + Angular lead", "sagar@company.com", new[] { "vivaan@company.com" });
        Assert.Contains("METHOD:REQUEST", ics);
        Assert.Contains("UID:22222222-0000-0000-0000-000000000001@talentpool", ics);
        Assert.Contains("DTSTART:20261210T053000Z", ics);
        Assert.Contains("DTEND:20261210T063000Z", ics);
        Assert.Contains("ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:vivaan@company.com", ics);
        Assert.Contains("SUMMARY:Interview: .NET + Angular lead", ics);
        Assert.True(ics.EndsWith("END:VCALENDAR\r\n"), "lines end with CRLF");
    }

    [Fact]
    public void Reschedule_and_cancel_reuse_the_uid_with_a_higher_sequence()
    {
        var moved = Ics.For(Iv(sequence: 2), "x", "a@b.c", new[] { "d@e.f" });
        var cancelled = Ics.For(Iv(sequence: 3), "x", "a@b.c", new[] { "d@e.f" }, cancel: true);
        Assert.Contains("SEQUENCE:2", moved);
        Assert.Contains("SEQUENCE:3", cancelled);
        Assert.Contains("METHOD:CANCEL", cancelled);
        Assert.Contains("STATUS:CANCELLED", cancelled);
    }

    [Fact]
    public void Long_calendar_lines_are_folded_and_text_is_escaped()
    {
        var ics = Ics.For(Iv(), new string('a', 120) + ", with; specials", "a@b.c", Array.Empty<string>());
        Assert.All(ics.Split("\r\n"), line => Assert.True(System.Text.Encoding.UTF8.GetByteCount(line) <= 75, line));
        Assert.Contains(@"\, with\; specials", ics.Replace("\r\n ", ""));
    }

    [Fact]
    public void Csv_quotes_commas_and_blocks_formulas()
    {
        var csv = Csv.Build(new[] { "Name", "Note" }, new[] { new object?[] { "Sharma, Vivaan", "=HYPERLINK(\"x\")" }, new object?[] { null, 5 } });
        var lines = csv.TrimStart('﻿').Split("\r\n");
        Assert.Equal("Name,Note", lines[0]);
        Assert.Equal("\"Sharma, Vivaan\",\"'=HYPERLINK(\"\"x\"\")\"", lines[1]);
        Assert.Equal(",5", lines[2]);
        Assert.True(csv.StartsWith('﻿'), "BOM so Excel reads UTF-8");
    }

    [Theory]
    [InlineData(0, 60, 30, 60, true)]    // starts inside
    [InlineData(0, 60, 60, 30, false)]   // back to back
    [InlineData(0, 60, -30, 30, false)]  // ends exactly at the start
    [InlineData(0, 60, -30, 31, true)]   // one minute overlap
    [InlineData(10, 20, 0, 60, true)]    // fully inside
    public void Interview_overlap(int aStart, int aLen, int bStart, int bLen, bool expected)
    {
        var t = new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero);
        Assert.Equal(expected, Schedule.Overlaps(t.AddMinutes(aStart), t.AddMinutes(aStart + aLen), t.AddMinutes(bStart), t.AddMinutes(bStart + bLen)));
    }
}
