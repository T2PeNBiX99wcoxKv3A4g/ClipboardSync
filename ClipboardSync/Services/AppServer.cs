#if DEBUG
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using PhotinoNetUtils.Hosting;

namespace ClipboardSync.Services;

/// <summary>
///     The one local HTTP server a debug build needs: Vite serves the page, and its proxy forwards
///     the data routes here because a page on <c>http://127.0.0.1:3300</c> cannot fetch another
///     scheme. A release build has no server at all; the app's own scheme answers everything.
/// </summary>
internal static class AppServer
{
    /// <summary>Starts the dev data plane and points the page at it.</summary>
    public static StaticServer Start()
    {
        var server = StaticServer.Start(
            Constants.DataDirectory,
            typeof(AppServer).Assembly,
            "Resources/wwwroot",
            MapData,
            // The page and its data share one origin: Vite proxies the path below.
            [],
            scheme: WindowManager.AppScheme,
            useUnixSocket: false,
            // The dev server's proxy points at a fixed port, which is why it is not picked by the OS.
            port: 3301,
            relativeDataUrl: true);

        DataPlane.BaseUrl = server.DataUrl;
        Constants.Logger.Information("Debug data plane at {Url}", DataPlane.BaseUrl);

        return server;
    }

    private static void MapData(WebApplication app, string token)
    {
        app.MapGet($"/data/{token}/history", async () =>
        {
            var (body, total) = await DataPlane.HistoryAsync();
            return Block(body, total);
        });

        app.MapGet($"/data/{token}/devices", async () =>
        {
            var (body, total) = await DataPlane.DevicesAsync();
            return Block(body, total);
        });

        // A clipboard screenshot is megabytes of PNG; as a response it keeps the browser's own cache
        // and connection pool, instead of a base64 string through the bridge.
        app.MapGet($"/data/{token}/image/{{id}}", async (string id) =>
        {
            var file = await DataPlane.ImagePathAsync(id);

            return file is null
                ? Results.NotFound()
                : BinaryContent.File(file, "image/png", range: false,
                    lastModified: File.GetLastWriteTimeUtc(file), maxAge: TimeSpan.FromMinutes(10));
        });
    }

    private static IResult Block(byte[] body, int total) =>
        BinaryContent.Bytes(body, DataBlock.ContentType,
            headers: new Dictionary<string, string> { [DataBlock.TotalHeader] = total.ToString() });
}
#endif
