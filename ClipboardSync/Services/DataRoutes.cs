using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using PhotinoNetUtils.Hosting;

namespace ClipboardSync.Services;

/// <summary>
///     Maps the data plane routes onto the shared static server: a release build reaches them
///     through <see cref="SchemeServer.ForwardData" /> on the app's own scheme, and a Debug build
///     through the Vite proxy on the fixed development port.
/// </summary>
internal static class DataRoutes
{
    public static void Map(WebApplication app, string token)
    {
        app.MapGet($"/data/{token}/history", HistoryAsync);
        app.MapGet($"/data/{token}/devices", DevicesAsync);
        app.MapGet($"/data/{token}/image/{{id}}", ImageAsync);
    }

    private static async Task<IResult> HistoryAsync()
    {
        var (body, total) = await DataPlane.HistoryAsync();
        return Block(body, total);
    }

    private static async Task<IResult> DevicesAsync()
    {
        var (body, total) = await DataPlane.DevicesAsync();
        return Block(body, total);
    }

    private static async Task<IResult> ImageAsync(string id)
    {
        var file = await DataPlane.ImagePathAsync(id);

        return file is null
            ? Results.NotFound()
            : BinaryContent.File(file, "image/png", range: false,
                lastModified: File.GetLastWriteTimeUtc(file), maxAge: TimeSpan.FromMinutes(10));
    }

    private static IResult Block(byte[] body, int total) =>
        BinaryContent.Bytes(body, DataBlock.ContentType,
            headers: new Dictionary<string, string>
            {
                [DataBlock.TotalHeader] = total.ToString(System.Globalization.CultureInfo.InvariantCulture)
            });
}
