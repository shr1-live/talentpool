using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Options;
using TalentPool.Api.Auth;
using TalentPool.Api.Data;
using TalentPool.Api.Services;
using Xunit;

namespace TalentPool.Tests;

/// <summary>Resume files must survive a redeploy: without Supabase Storage they live in the database, not on the host disk.</summary>
public class ResumeStorageTests
{
    private sealed class Env : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "t";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = "";
        public string EnvironmentName { get; set; } = "Production";
        public string ContentRootPath { get; set; } = Path.Combine(Path.GetTempPath(), "tp-nodisk-" + Guid.NewGuid());
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class Accessor : IHttpContextAccessor
    {
        public HttpContext? HttpContext { get; set; } = Make();
        public static HttpContext Make()
        {
            var c = new DefaultHttpContext();
            c.Request.Scheme = "https";
            c.Request.Host = new HostString("api.example.com");
            return c;
        }
    }

    private sealed class Factory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new();
    }

    private static ServiceProvider Services() => Services(Guid.NewGuid().ToString());

    private static ServiceProvider Services(string dbName) =>
        new ServiceCollection()
            .AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName))
            .AddSingleton<IWebHostEnvironment>(new Env())
            .AddSingleton<IOptions<SupabaseOptions>>(Options.Create(new SupabaseOptions())) // no Supabase key: the case that lost files
            .AddSingleton<IHttpClientFactory>(new Factory())
            .AddSingleton<IHttpContextAccessor>(new Accessor())
            .AddDataProtection().Services
            .AddLogging()
            .AddScoped<ResumeService>()
            .BuildServiceProvider();

    private const string Text = "Shivanshu built Cover Care on five .NET microservices.";

    [Fact]
    public async Task Without_Supabase_the_file_is_kept_in_the_database_and_reads_back()
    {
        var sp = Services();
        var id = Guid.NewGuid();
        string path;
        using (var scope = sp.CreateScope())
            path = await scope.ServiceProvider.GetRequiredService<ResumeService>().StoreAsync(id, Encoding.UTF8.GetBytes(Text), "My Resume.txt", default);
        Assert.StartsWith("db:", path);

        // a new scope (as after a restart) still finds it, and the host disk holds nothing
        using var scope2 = sp.CreateScope();
        Assert.Equal(1, await scope2.ServiceProvider.GetRequiredService<AppDbContext>().ResumeFiles.CountAsync());
        Assert.Equal(Text, await scope2.ServiceProvider.GetRequiredService<ResumeService>().ReadTextAsync(path, "My Resume.txt", default));
        Assert.False(Directory.Exists(Path.Combine(scope2.ServiceProvider.GetRequiredService<IWebHostEnvironment>().ContentRootPath, "uploads")));
    }

    [Fact]
    public async Task A_missing_file_reads_as_null_not_an_error()
    {
        using var scope = Services().CreateScope();
        Assert.Null(await scope.ServiceProvider.GetRequiredService<ResumeService>().ReadTextAsync("db:nobody/none.txt", "none.txt", default));
    }

    [Fact]
    public async Task The_download_link_opens_the_file_and_a_forged_link_does_not()
    {
        using var scope = Services().CreateScope();
        var svc = scope.ServiceProvider.GetRequiredService<ResumeService>();
        var path = await svc.StoreAsync(Guid.NewGuid(), Encoding.UTF8.GetBytes(Text), "r.txt", default);

        var url = await svc.SignedUrlAsync(path, default);
        Assert.NotNull(url);
        Assert.StartsWith("https://api.example.com/api/files/db/", url);
        var token = Uri.UnescapeDataString(url![(url.IndexOf("/api/files/db/", StringComparison.Ordinal) + "/api/files/db/".Length)..]);

        var opened = await svc.OpenDbLinkAsync(token, default);
        Assert.NotNull(opened);
        Assert.Equal(Text, Encoding.UTF8.GetString(opened!.Value.Bytes));
        Assert.Equal("text/plain", opened.Value.ContentType);

        Assert.Null(await svc.OpenDbLinkAsync(token + "x", default));
        Assert.Null(await svc.OpenDbLinkAsync("not-a-token", default));
        Assert.Null(await svc.OpenDbLinkAsync(Convert.ToBase64String(Encoding.UTF8.GetBytes(path)), default)); // the raw path is not a valid link
    }

    [Fact]
    public async Task A_replaced_file_is_deleted_and_two_uploads_in_one_second_do_not_collide()
    {
        using var scope = Services().CreateScope();
        var svc = scope.ServiceProvider.GetRequiredService<ResumeService>();
        var id = Guid.NewGuid();
        var first = await svc.StoreAsync(id, Encoding.UTF8.GetBytes("one"), "r.txt", default);
        var second = await svc.StoreAsync(id, Encoding.UTF8.GetBytes("two"), "r.txt", default); // same name, same second
        Assert.NotEqual(first, second);

        await svc.DeleteAsync(first, default);
        Assert.Null(await svc.ReadTextAsync(first, "r.txt", default));
        Assert.Equal("two", await svc.ReadTextAsync(second, "r.txt", default));
        await svc.DeleteAsync("local:x/y.txt", default); // other kinds of path are left alone, no error
        await svc.DeleteAsync(null, default);
    }

    [Fact]
    public async Task An_old_disk_path_gives_no_link_in_production_and_reads_as_null()
    {
        using var scope = Services().CreateScope();
        var svc = scope.ServiceProvider.GetRequiredService<ResumeService>();
        Assert.Null(await svc.SignedUrlAsync("local:abc/old.txt", default));
        Assert.Null(await svc.ReadTextAsync("local:abc/old.txt", "old.txt", default));
    }
}
