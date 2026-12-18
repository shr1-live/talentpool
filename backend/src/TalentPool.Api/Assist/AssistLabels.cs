using TalentPool.Api.Domain;

namespace TalentPool.Api.Assist;

/// <summary>
/// Who may read which resume in Atlas. Labels are decided here, on the server, from the person's role; the request never
/// supplies them.
///
/// Each resume is pushed as up to two documents, each with ONE label:
///   resume-{id}        label p-{id}      readable only by the owner (the token for that person carries exactly that label)
///   resume-sales-{id}  label sales-real  readable by Sales, managers and admins (sales-demo for seeded demo people)
///
/// The sales document exists only for candidates (the same people the talent pool lists). Sales, manager and admin tokens
/// carry one role label, so the token never grows with the pool and stays far below the 50-label limit. Demo and real data
/// never mix: demo sign-ins carry sales-demo, registered users sales-real.
/// </summary>
public static class AssistLabels
{
    public const string SalesReal = "sales-real";
    public const string SalesDemo = "sales-demo";

    public static string Own(Guid profileId) => "p-" + profileId.ToString("N");
    public static string OwnDocumentId(Guid profileId) => "resume-" + profileId.ToString("N");
    public static string SalesDocumentId(Guid profileId) => "resume-sales-" + profileId.ToString("N");
    public static string SalesLabel(bool isDemo) => isDemo ? SalesDemo : SalesReal;

    /// <summary>The labels in a person's token.</summary>
    public static string[] ForUser(string role, bool isDemo, Guid profileId) =>
        role == Roles.Candidate ? new[] { Own(profileId) } : new[] { SalesLabel(isDemo) };

    /// <summary>The documents to hold for one person's resume: (external id, label).</summary>
    public static IReadOnlyList<(string ExternalId, string Label)> DocumentsFor(string role, bool isDemo, Guid profileId)
    {
        var docs = new List<(string, string)> { (OwnDocumentId(profileId), Own(profileId)) };
        if (role == Roles.Candidate) docs.Add((SalesDocumentId(profileId), SalesLabel(isDemo)));
        return docs;
    }

    /// <summary>Atlas rule: a "label" document is readable only by tokens whose labels contain its label.</summary>
    public static bool CanRead(IEnumerable<string> tokenLabels, string documentLabel) => tokenLabels.Contains(documentLabel);
}
