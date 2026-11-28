using System.Text;
using ClipboardSync.Services;
using Microsoft.Extensions.FileProviders;
using Photino.NET;
using PhotinoNetUtils.Messaging;

namespace ClipboardSync.Hosting;

/// <summary>
///     The only transport the interface uses: the app's own scheme (<c>clipboardsync://</c>) carries
///     the built page, its assets, the JSON calls and the binary data plane, and this class answers
///     every one of them directly. There is no HTTP server, no port and no token in the app.
/// </summary>
/// <remarks>
///     A call or a data route is answered on a worker thread and posted back with
///     <see cref="PhotinoWindow.ReplyResource" />, so a slow handler never holds the thread the
///     browser asked on. A file is handed over as a path and streamed by the native layer.
/// </remarks>
internal sealed class SchemeHost
{
    /// <summary>Where the page's calls are answered: one POST, one envelope.</summary>
    private const string CallPath = "/rpc";

    /// <summary>The extensions the built interface actually uses; anything else is a download.</summary>
    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".map"] = "application/json; charset=utf-8",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".webp"] = "image/webp",
        [".gif"] = "image/gif",
        [".ico"] = "image/x-icon",
        [".woff"] = "font/woff",
        [".woff2"] = "font/woff2",
        [".ttf"] = "font/ttf",
        [".wasm"] = "application/wasm",
        [".txt"] = "text/plain; charset=utf-8"
    };

    private readonly string _root;
    private readonly IFileProvider _embedded;

    private SchemeHost(string root, IFileProvider embedded)
    {
        _root = root;
        _embedded = embedded;
    }

    /// <summary>
    ///     A folder under the app's data directory wins over the copy embedded in the assembly, so a
    ///     build can be dropped in without rebuilding the app.
    /// </summary>
    public static SchemeHost Create()
    {
        var root = Path.Combine(Constants.DataDirectory, "wwwroot");
        Directory.CreateDirectory(root);

        return new SchemeHost(root,
            new ManifestEmbeddedFileProvider(typeof(SchemeHost).Assembly, "Resources/wwwroot"));
    }

    /// <summary>The handler to register with <see cref="PhotinoWindow.RegisterResourceHandler" />.</summary>
    public PhotinoResourceResponse? Handle(object sender, ulong requestId, string method, string url,
                                           string requestHeaders, ReadOnlyMemory<byte> body)
    {
        try
        {
            var uri = new Uri(url);
            var path = Uri.UnescapeDataString(uri.AbsolutePath);

            if (path.Equals(CallPath, StringComparison.Ordinal) ||
                path.StartsWith(CallPath + "/", StringComparison.Ordinal))
                return Call(sender as PhotinoWindow, requestId, method, body);

            if (path.Equals(DataPlane.BasePath, StringComparison.Ordinal) ||
                path.StartsWith(DataPlane.BasePath + "/", StringComparison.Ordinal))
                return AnswerLater(requestId, () => DataPlane.HandleAsync(path), path);

            return File(path);
        }
        catch (Exception ex)
        {
            Constants.Logger.Warning(ex, "Scheme request for {Url} failed", url);
            return Error(500, "Internal Server Error");
        }
    }

    /// <summary>
    ///     Starts the bridge on a worker thread and leaves the request open until it answers, so the
    ///     page's thread is free while a handler works.
    /// </summary>
    private static PhotinoResourceResponse? Call(PhotinoWindow? window, ulong requestId, string method,
                                                 ReadOnlyMemory<byte> body)
    {
        if (!string.Equals(method, "POST", StringComparison.OrdinalIgnoreCase))
            return Error(405, "Method Not Allowed");

        var request = body.IsEmpty ? "{}" : Encoding.UTF8.GetString(body.Span);

        _ = Task.Run(async () =>
        {
            try
            {
                var reply = await NativeBridge.HandleAndReplyAsync(window, request);

                PhotinoWindow.ReplyResource(requestId, new()
                {
                    Headers = "Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store",
                    Body = new MemoryStream(Encoding.UTF8.GetBytes(reply ?? "null"))
                });
            }
            catch (Exception ex)
            {
                Constants.Logger.Error(ex, "Scheme call failed");
                PhotinoWindow.ReplyResource(requestId, Error(500, "Internal Server Error"));
            }
        });

        return null;
    }

    /// <summary>Answers a data route once its work is done, instead of blocking the browser's thread.</summary>
    private static PhotinoResourceResponse? AnswerLater(ulong requestId,
                                                        Func<Task<PhotinoResourceResponse?>> work,
                                                        string path)
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var response = await work();

                PhotinoWindow.ReplyResource(requestId, response ?? Error(404, "Not Found"));
            }
            catch (Exception ex)
            {
                Constants.Logger.Warning(ex, "Scheme data request for {Path} failed", path);
                PhotinoWindow.ReplyResource(requestId, Error(500, "Internal Server Error"));
            }
        });

        return null;
    }

    /// <summary>One file from the embedded copy, or from the folder that overrides it.</summary>
    private PhotinoResourceResponse? File(string path)
    {
        var relative = path.TrimStart('/');

        // Nothing outside the root, and nothing that climbs out of it.
        if (relative.Contains("..", StringComparison.Ordinal) || Path.IsPathRooted(relative))
            return Error(400, "Bad Request");

        if (relative.Length == 0)
            relative = "index.html";

        // A file on disk wins over the embedded copy, so a build can be overridden without
        // rebuilding the app.
        if (OnDisk(relative) is { } onDisk)
            return Asset(relative, onDisk);

        var file = _embedded.GetFileInfo(relative);

        if (!file.Exists || file.IsDirectory)
        {
            // A route the interface owns is answered by the app's entry document, not by a 404.
            relative = "index.html";

            if (OnDisk(relative) is { } entry)
                return Asset(relative, entry);

            file = _embedded.GetFileInfo(relative);

            if (!file.Exists || file.IsDirectory)
            {
                Constants.Logger.Warning("Scheme file {Relative} not found", relative);
                return Error(404, "Not Found");
            }
        }

        return Asset(relative, null, file.Length, file.CreateReadStream());
    }

    /// <summary>The physical file a path names, or null when there is none.</summary>
    private string? OnDisk(string relative)
    {
        var file = Path.Combine(_root, relative);
        return System.IO.File.Exists(file) ? file : null;
    }

    /// <summary>
    ///     One asset with the headers a browser needs. A file on disk is streamed by the native
    ///     layer; one that only exists inside the assembly has to be read here.
    /// </summary>
    private static PhotinoResourceResponse Asset(string relative, string? physical, long length = 0,
                                                 Stream? body = null)
    {
        var contentType = ContentTypes.TryGetValue(Path.GetExtension(relative), out var known)
            ? known
            : "application/octet-stream";

        // The bundler fingerprints everything under assets/, so those never change under one name.
        var cache = relative.StartsWith("assets/", StringComparison.OrdinalIgnoreCase)
            ? "public, max-age=31536000, immutable"
            : "no-cache";

        if (physical is { Length: > 0 })
        {
            return new()
            {
                Headers = $"Content-Type: {contentType}\r\nCache-Control: {cache}\r\n" +
                          $"Content-Length: {new FileInfo(physical).Length}",
                FilePath = physical
            };
        }

        return new()
        {
            Headers = $"Content-Type: {contentType}\r\nCache-Control: {cache}\r\nContent-Length: {length}",
            Body = body
        };
    }

    private static PhotinoResourceResponse Error(int status, string reason) =>
        new()
        {
            StatusCode = status,
            Headers = "Content-Type: text/plain; charset=utf-8\r\nCache-Control: no-store",
            Body = new MemoryStream(Encoding.UTF8.GetBytes(reason))
        };
}
