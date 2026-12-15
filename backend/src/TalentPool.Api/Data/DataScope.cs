namespace TalentPool.Api.Data;

/// <summary>
/// Which data a request may see. Demo = true: only demo data (password-less demo sign-in). Demo = false: only real data (registered users).
/// Demo = null: everything (background workers and public endpoints). Set once per request after sign-in.
/// </summary>
public sealed class DataScope
{
    public bool? Demo { get; set; }
}
