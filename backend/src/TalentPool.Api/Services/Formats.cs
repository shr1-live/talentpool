using System.Globalization;
using System.Text;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Services;

// Pure formatting helpers (no database), unit-tested in TalentPool.Tests/FormatsTests.cs.

/// <summary>Builds RFC 5545 calendar files. The same UID with a higher SEQUENCE updates or cancels the event.</summary>
public static class Ics
{
    public static string For(Interview iv, string summary, string organiserEmail, IEnumerable<string> attendees, bool cancel = false)
    {
        static string Esc(string s) => s.Replace("\\", "\\\\").Replace(";", "\\;").Replace(",", "\\,").Replace("\r", "").Replace("\n", "\\n");
        static string Utc(DateTimeOffset t) => t.UtcDateTime.ToString("yyyyMMdd'T'HHmmss'Z'");
        var sb = new StringBuilder();
        void Line(string s) => sb.Append(Fold(s)).Append("\r\n");
        Line("BEGIN:VCALENDAR");
        Line("PRODID:-//TalentPool//Interviews//EN");
        Line("VERSION:2.0");
        Line("CALSCALE:GREGORIAN");
        Line(cancel ? "METHOD:CANCEL" : "METHOD:REQUEST");
        Line("BEGIN:VEVENT");
        Line($"UID:{iv.Id}@talentpool");
        Line($"SEQUENCE:{iv.IcalSequence}");
        Line($"DTSTAMP:{Utc(DateTimeOffset.UtcNow)}");
        Line($"DTSTART:{Utc(iv.StartsAt)}");
        Line($"DTEND:{Utc(iv.EndsAt)}");
        Line($"SUMMARY:{Esc(summary)}");
        if (!string.IsNullOrWhiteSpace(iv.MeetingUrl))
        {
            Line($"LOCATION:{Esc(iv.MeetingUrl)}");
            Line($"URL:{Esc(iv.MeetingUrl)}");
        }
        Line($"ORGANIZER:mailto:{organiserEmail}");
        foreach (var a in attendees.Distinct()) Line($"ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:{a}");
        Line($"STATUS:{(cancel ? "CANCELLED" : "CONFIRMED")}");
        Line("END:VEVENT");
        Line("END:VCALENDAR");
        return sb.ToString();
    }

    /// <summary>Lines longer than 75 octets are folded with CRLF + space, as the format requires.</summary>
    internal static string Fold(string line)
    {
        if (Encoding.UTF8.GetByteCount(line) <= 75) return line;
        var sb = new StringBuilder();
        var count = 0;
        foreach (var ch in line)
        {
            var size = Encoding.UTF8.GetByteCount(ch.ToString());
            if (count + size > 75) { sb.Append("\r\n "); count = 1; }
            sb.Append(ch);
            count += size;
        }
        return sb.ToString();
    }
}

/// <summary>CSV files that open cleanly in Excel.</summary>
public static class Csv
{
    /// <summary>RFC 4180 CSV with a UTF-8 BOM so Excel shows names correctly.</summary>
    public static string Build(string[] header, IEnumerable<object?[]> rows)
    {
        static string Cell(object? v)
        {
            var s = v switch
            {
                null => "",
                DateTimeOffset d => d.UtcDateTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture),
                DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
                _ => v.ToString() ?? "",
            };
            // Leading = + - @ would run as a formula in Excel.
            if (s.Length > 0 && "=+-@".Contains(s[0])) s = "'" + s;
            return s.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
        }
        var sb = new StringBuilder("﻿");
        sb.Append(string.Join(',', header.Select(Cell))).Append("\r\n");
        foreach (var r in rows) sb.Append(string.Join(',', r.Select(Cell))).Append("\r\n");
        return sb.ToString();
    }
}

public static class Schedule
{
    /// <summary>True when two time ranges overlap (touching ends don't count).</summary>
    public static bool Overlaps(DateTimeOffset aStart, DateTimeOffset aEnd, DateTimeOffset bStart, DateTimeOffset bEnd) => aStart < bEnd && bStart < aEnd;
}
