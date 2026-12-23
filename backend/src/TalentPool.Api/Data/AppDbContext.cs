using Microsoft.EntityFrameworkCore;
using TalentPool.Api.Domain;

namespace TalentPool.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options, DataScope? scope = null) : DbContext(options), Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.IDataProtectionKeyContext
{
    /// <summary>Read by the query filters below (EF evaluates it per context instance, so each request filters for its own sign-in).</summary>
    private bool? DemoScope => scope?.Demo;

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        // New requirements and clients made from a demo sign-in are demo data too.
        if (scope?.Demo == true)
            foreach (var e in ChangeTracker.Entries().Where(x => x.State == EntityState.Added))
            {
                if (e.Entity is Requirement r) r.IsDemo = true;
                else if (e.Entity is Client c) c.IsDemo = true;
                else if (e.Entity is Project pr) pr.IsDemo = true;
                else if (e.Entity is Profile pf) pf.IsDemo = true;
            }
        return base.SaveChangesAsync(ct);
    }

    public DbSet<SkillCategory> SkillCategories => Set<SkillCategory>();
    public DbSet<Skill> Skills => Set<Skill>();
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<ProfileSkill> ProfileSkills => Set<ProfileSkill>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<Requirement> Requirements => Set<Requirement>();
    public DbSet<RequirementSkill> RequirementSkills => Set<RequirementSkill>();
    public DbSet<MatchScore> MatchScores => Set<MatchScore>();
    public DbSet<Interest> Interests => Set<Interest>();
    public DbSet<Shortlist> Shortlists => Set<Shortlist>();
    public DbSet<Interview> Interviews => Set<Interview>();
    public DbSet<InterviewParticipant> InterviewParticipants => Set<InterviewParticipant>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<ActivityLog> ActivityLog => Set<ActivityLog>();
    public DbSet<Allocation> Allocations => Set<Allocation>();
    public DbSet<AvailabilityAlert> AvailabilityAlerts => Set<AvailabilityAlert>();
    public DbSet<Resume> Resumes => Set<Resume>();
    public DbSet<ResumeFile> ResumeFiles => Set<ResumeFile>();
    /// <summary>Keys that sign the short-lived resume download links; kept here so a restart does not break a link.</summary>
    public DbSet<Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.DataProtectionKey> DataProtectionKeys => Set<Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.DataProtectionKey>();
    public DbSet<EmailOutbox> EmailOutbox => Set<EmailOutbox>();
    public DbSet<ResourceRequest> ResourceRequests => Set<ResourceRequest>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<ResourceRequestLink> ResourceRequestLinks => Set<ResourceRequestLink>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        // Table names are set explicitly so they never depend on DbSet naming.
        // All tables live in the "talentpool" schema (database/migrations), so the app can share a Supabase project.
        b.HasDefaultSchema("talentpool");

        b.Entity<SkillCategory>().ToTable("skill_categories");

        b.Entity<Skill>(e =>
        {
            e.ToTable("skills");
            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Profile>(e =>
        {
            e.ToTable("profiles");
            e.HasQueryFilter(x => DemoScope == null || x.IsDemo == DemoScope);
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.UpdatedAt).HasDefaultValueSql("now()");
            e.HasMany(x => x.Skills).WithOne().HasForeignKey(x => x.ProfileId);
        });

        b.Entity<ProfileSkill>(e =>
        {
            e.ToTable("profile_skills");
            e.HasKey(x => new { x.ProfileId, x.SkillId });
            e.HasOne(x => x.Skill).WithMany().HasForeignKey(x => x.SkillId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Client>(e =>
        {
            e.ToTable("clients");
            e.HasQueryFilter(x => DemoScope == null || x.IsDemo == DemoScope);
        });

        b.Entity<Requirement>(e =>
        {
            e.ToTable("requirements");
            e.HasQueryFilter(x => DemoScope == null || x.IsDemo == DemoScope);
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
            e.HasOne(x => x.Creator).WithMany().HasForeignKey(x => x.CreatedBy);
            e.HasMany(x => x.Skills).WithOne().HasForeignKey(x => x.RequirementId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.UpdatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<RequirementSkill>(e =>
        {
            e.ToTable("requirement_skills");
            e.HasKey(x => new { x.RequirementId, x.SkillId });
            e.HasOne(x => x.Skill).WithMany().HasForeignKey(x => x.SkillId);
        });

        b.Entity<MatchScore>(e =>
        {
            e.ToTable("match_scores");
            e.HasQueryFilter(x => DemoScope == null || Requirements.Any(r => r.Id == x.RequirementId));
            e.HasKey(x => new { x.RequirementId, x.ProfileId });
            e.Property(x => x.ComputedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Interest>(e =>
        {
            e.ToTable("interests");
            e.HasQueryFilter(x => DemoScope == null || Requirements.Any(r => r.Id == x.RequirementId));
            e.HasKey(x => new { x.RequirementId, x.ProfileId });
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Shortlist>(e =>
        {
            e.ToTable("shortlists");
            e.HasQueryFilter(x => DemoScope == null || Requirements.Any(r => r.Id == x.RequirementId));
            e.HasKey(x => new { x.RequirementId, x.ProfileId });
            e.HasOne(x => x.Profile).WithMany().HasForeignKey(x => x.ProfileId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.StageChangedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Interview>(e =>
        {
            e.ToTable("interviews");
            e.HasQueryFilter(x => DemoScope == null || Requirements.Any(r => r.Id == x.RequirementId));
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.HasOne(x => x.Requirement).WithMany().HasForeignKey(x => x.RequirementId);
            e.HasMany(x => x.Participants).WithOne(x => x.Interview).HasForeignKey(x => x.InterviewId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.UpdatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.Reminded24hAt).HasColumnName("reminded_24h_at");
            e.Property(x => x.Reminded1hAt).HasColumnName("reminded_1h_at");
            e.Ignore(x => x.EndsAt);
        });

        b.Entity<InterviewParticipant>(e =>
        {
            e.ToTable("interview_participants");
            e.HasQueryFilter(x => DemoScope == null || Profiles.Any(p => p.Id == x.ProfileId));
            e.HasKey(x => new { x.InterviewId, x.ProfileId });
            e.HasOne(x => x.Profile).WithMany().HasForeignKey(x => x.ProfileId);
        });

        b.Entity<Notification>(e =>
        {
            e.ToTable("notifications");
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.HasOne(x => x.Sender).WithMany().HasForeignKey(x => x.SenderId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<ActivityLog>(e =>
        {
            e.ToTable("activity_log");
            e.HasQueryFilter(x => DemoScope == null || (x.RequirementId == null ? Profiles.Any(p => p.Id == x.ActorId) : Requirements.Any(r => r.Id == x.RequirementId)));
            // Declares the FK so EF inserts the requirement before its log row (a new requirement and its log are saved together).
            e.HasOne<Requirement>().WithMany().HasForeignKey(x => x.RequirementId).OnDelete(DeleteBehavior.NoAction);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Allocation>(e =>
        {
            e.ToTable("allocations");
            e.HasQueryFilter(x => DemoScope == null || Profiles.Any(p => p.Id == x.ProfileId));
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.HasOne(x => x.Profile).WithMany().HasForeignKey(x => x.ProfileId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<AvailabilityAlert>(e =>
        {
            e.ToTable("availability_alerts");
            e.HasQueryFilter(x => DemoScope == null || Profiles.Any(p => p.Id == x.ProfileId));
            e.HasKey(x => new { x.RequirementId, x.ProfileId });
        });

        b.Entity<Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.DataProtectionKey>(e =>
        {
            e.ToTable("data_protection_keys");
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.FriendlyName).HasColumnName("friendly_name");
            e.Property(x => x.Xml).HasColumnName("xml");
        });

        b.Entity<ResumeFile>(e =>
        {
            e.ToTable("resume_files");
            e.HasKey(x => x.Path);
            e.Property(x => x.Path).HasColumnName("path");
            e.Property(x => x.Content).HasColumnName("content");
            e.Property(x => x.ContentType).HasColumnName("content_type");
            e.Property(x => x.CreatedAt).HasColumnName("created_at").HasDefaultValueSql("now()");
        });

        b.Entity<Resume>(e =>
        {
            e.ToTable("resumes");
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.Property(x => x.Data).HasColumnType("jsonb");
            e.HasOne(x => x.Profile).WithMany().HasForeignKey(x => x.ProfileId);
            e.HasOne(x => x.Requirement).WithMany().HasForeignKey(x => x.RequirementId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.UpdatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<EmailOutbox>(e =>
        {
            e.ToTable("email_outbox");
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<ResourceRequest>(e =>
        {
            e.ToTable("resource_requests");
            e.HasQueryFilter(x => DemoScope == null || Profiles.Any(p => p.Id == x.ProfileId));
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.HasOne(x => x.Profile).WithMany().HasForeignKey(x => x.ProfileId);
            e.HasOne(x => x.Requirement).WithMany().HasForeignKey(x => x.RequirementId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(x => x.Requester).WithMany().HasForeignKey(x => x.RequestedBy).OnDelete(DeleteBehavior.SetNull);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<Project>(e =>
        {
            e.ToTable("projects");
            e.HasQueryFilter(x => DemoScope == null || x.IsDemo == DemoScope);
            e.Property(x => x.Id).HasDefaultValueSql("gen_random_uuid()");
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.Property(x => x.UpdatedAt).HasDefaultValueSql("now()");
        });

        b.Entity<ResourceRequestLink>(e =>
        {
            e.ToTable("resource_request_links");
            e.HasKey(x => x.Token);
            e.HasOne(x => x.Request).WithMany().HasForeignKey(x => x.RequestId);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
        });
    }
}
