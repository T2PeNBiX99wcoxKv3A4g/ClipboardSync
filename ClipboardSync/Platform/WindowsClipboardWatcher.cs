using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using PhotinoNetUtils.Interop;

namespace ClipboardSync.Platform;

/// <summary>
///     Watches the Windows clipboard from a hidden window on a dedicated STA thread. The OS tells the
///     window when the clipboard changes, so nothing polls it. A read that cannot get the lock is
///     retried a couple of times and then skipped.
/// </summary>
[SupportedOSPlatform("windows")]
[Singleton]
internal partial class WindowsClipboardWatcher : IClipboardWatcher
{
    private const uint WmDestroy = 0x0002;
    private const uint WmTimer = 0x0113;
    private const uint GmemMoveable = 0x0002;
    private const int ReadAttempts = 15;
    private const int ReadRetryMs = 30;
    private const int ReadGateTimeoutMs = 1_000;
    private static readonly UIntPtr TimerId = new(1);
    private static readonly uint[] RetryDelays = [50, 100, 200, 400, 800, 800, 800, 800, 800, 800];

    private enum ReadStatus
    {
        Success,
        Retry,
        Skipped
    }

    private readonly record struct ClipboardRead(ReadStatus Status, string? Text, byte[]? Png, string[]? Files);

    private readonly string _className = $"ClipboardSync.Clipboard.{Guid.NewGuid():N}";
    private readonly SemaphoreSlim _clipboardGate = new(1, 1);
    private readonly ManualResetEventSlim _ready = new();
    private IntPtr _hwnd = IntPtr.Zero;
    private string? _lastFiles;
    private string? _lastImageHash;
    private string? _lastText;
    private bool _listening;
    private int _retryAttempt;

    private Thread? _thread;
    private NativeMethods.WndProcDelegate? _wndProc;

    public event Action<string>? TextCopied;

    public event Action<byte[]>? ImageCopied;

    public event Action<string[]>? FilesCopied;

    public void Start()
    {
        EnsureThread();

        if (_listening)
            return;

        if (!_ready.Wait(TimeSpan.FromSeconds(2)) || _hwnd == IntPtr.Zero)
        {
            Log.Warning("The clipboard listener window could not be created");
            return;
        }

        _retryAttempt = 0;
        _listening = NativeMethods.AddClipboardFormatListener(_hwnd);
        if (_listening)
            Log.Information("Watching the Windows clipboard");
        else
            Log.Warning("Could not register the clipboard listener");
    }

    public void Stop()
    {
        if (!_listening)
            return;

        _listening = false;
        _retryAttempt = 0;
        _lastFiles = null;
        _lastImageHash = null;
        _lastText = null;

        if (_hwnd != IntPtr.Zero)
        {
            KillTimer(_hwnd, TimerId);
            NativeMethods.RemoveClipboardFormatListener(_hwnd);
        }
    }

    public void Dispose() => Stop();

    public string? ReadText()
    {
        if (_clipboardGate.Wait(ReadGateTimeoutMs))
        {
            try
            {
                if (NativeMethods.OpenClipboard(IntPtr.Zero))
                {
                    try
                    {
                        return ReadTextCore();
                    }
                    finally
                    {
                        NativeMethods.CloseClipboard();
                    }
                }
            }
            finally
            {
                _clipboardGate.Release();
            }
        }

        Log.Debug("The clipboard stayed locked; skipping this change");
        return null;
    }

    public bool WriteText(string text)
    {
        if (!_clipboardGate.Wait(2000))
            return false;

        try
        {
            for (var attempt = 0; attempt < ReadAttempts; attempt++)
            {
                try
                {
                    if (TryWriteText(text))
                    {
                        _lastText = text;
                        _lastImageHash = null;
                        _lastFiles = null;
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    Log.Debug(ex, "Could not write the clipboard text");
                }

                Thread.Sleep(ReadRetryMs);
            }

            Log.Warning("The clipboard stayed locked; could not write the received text");
            return false;
        }
        finally
        {
            _clipboardGate.Release();
        }
    }

    public bool WriteImage(byte[] png)
    {
        if (!_clipboardGate.Wait(2000))
        {
            Log.Warning("The clipboard was busy; could not write the received image");
            return false;
        }

        try
        {
            for (var attempt = 0; attempt < ReadAttempts; attempt++)
            {
                try
                {
                    if (TryWriteImage(png))
                    {
                        _lastImageHash = Convert.ToHexString(SHA256.HashData(png));
                        _lastText = null;
                        _lastFiles = null;
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    Log.Debug(ex, "Could not write the clipboard image");
                }

                Thread.Sleep(ReadRetryMs);
            }

            Log.Warning("The clipboard stayed locked; could not write the received image");
            return false;
        }
        finally
        {
            _clipboardGate.Release();
        }
    }

    public bool WriteFiles(IReadOnlyList<string> paths)
    {
        var valid = paths.Where(path => File.Exists(path) || Directory.Exists(path)).ToArray();
        if (valid.Length == 0)
            return false;

        if (!_clipboardGate.Wait(2000))
            return false;

        try
        {
            for (var attempt = 0; attempt < ReadAttempts; attempt++)
            {
                try
                {
                    if (TryWriteFiles(valid))
                    {
                        _lastFiles = string.Join('\n', valid);
                        _lastImageHash = null;
                        _lastText = null;
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    Log.Debug(ex, "Could not write the clipboard file list");
                }

                Thread.Sleep(ReadRetryMs);
            }

            Log.Warning("The clipboard stayed locked; could not write the file list");
            return false;
        }
        finally
        {
            _clipboardGate.Release();
        }
    }

    private void EnsureThread()
    {
        if (_thread is not null)
            return;

        _thread = new(ThreadProc)
        {
            IsBackground = true,
            Name = "ClipboardSync.Clipboard"
        };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
    }

    private void ThreadProc()
    {
        var hInstance = NativeMethods.GetModuleHandle(null);
        _wndProc = WindowProc;

        var windowClass = new NativeMethods.WndClassEx
        {
            cbSize = (uint)Marshal.SizeOf<NativeMethods.WndClassEx>(),
            lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_wndProc),
            hInstance = hInstance,
            lpszClassName = _className
        };
        NativeMethods.RegisterClassEx(ref windowClass);

        _hwnd = NativeMethods.CreateWindowEx(
            0, _className, Constants.Name, 0, 0, 0, 0, 0,
            IntPtr.Zero, IntPtr.Zero, hInstance, IntPtr.Zero);
        _ready.Set();

        while (NativeMethods.GetMessage(out var message, IntPtr.Zero, 0, 0) > 0)
        {
            NativeMethods.TranslateMessage(ref message);
            NativeMethods.DispatchMessage(ref message);
        }

        _hwnd = IntPtr.Zero;
    }

    private IntPtr WindowProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        switch (msg)
        {
            case NativeMethods.WmClipboardUpdate:
                KillTimer(hWnd, TimerId);
                _retryAttempt = 0;
                Publish();
                return IntPtr.Zero;

            case WmTimer:
                KillTimer(hWnd, TimerId);
                Publish();
                return IntPtr.Zero;

            case WmDestroy:
                KillTimer(hWnd, TimerId);
                NativeMethods.PostQuitMessage(0);
                return IntPtr.Zero;
        }

        return NativeMethods.DefWindowProc(hWnd, msg, wParam, lParam);
    }

    private void Publish()
    {
        var read = ReadClipboard();

        if (read.Status == ReadStatus.Retry)
        {
            ScheduleRetry();
            return;
        }

        _retryAttempt = 0;

        if (read.Status != ReadStatus.Success)
            return;

        if (read.Files is { Length: > 0 } files)
        {
            var signature = string.Join('\n', files);
            var changed = signature != _lastFiles;
            _lastFiles = signature;
            _lastImageHash = null;
            _lastText = null;

            if (!changed)
                return;

            Try.Run(() => FilesCopied?.Invoke(files))
                .OnFailure(ex => Log.Warning(ex, "Clipboard file handler failed"));
            return;
        }

        if (read.Png is { Length: > 0 } png)
        {
            var hash = Convert.ToHexString(SHA256.HashData(png));
            var changed = hash != _lastImageHash;
            _lastImageHash = hash;
            _lastFiles = null;
            _lastText = null;

            if (!changed)
                return;

            Try.Run(() => ImageCopied?.Invoke(png))
                .OnFailure(ex => Log.Warning(ex, "Clipboard image handler failed"));
            return;
        }

        if (string.IsNullOrEmpty(read.Text))
        {
            // The clipboard was cleared or holds an unsupported format; forget what was there
            // before so the next copy of the same content is not mistaken for an unchanged one.
            _lastText = null;
            _lastFiles = null;
            _lastImageHash = null;
            return;
        }

        var textChanged = read.Text != _lastText;
        _lastText = read.Text;
        _lastFiles = null;
        _lastImageHash = null;

        if (!textChanged)
            return;

        Try.Run(() => TextCopied?.Invoke(read.Text))
            .OnFailure(ex => Log.Warning(ex, "Clipboard handler failed"));
    }

    /// <summary>
    ///     Reads the clipboard while retrying the brief moment another process still holds it open.
    ///     The image conversion also happens under this gate, so a failed read is never mistaken for
    ///     an empty image.
    /// </summary>
    private ClipboardRead ReadClipboard()
    {
        if (IsOwnedByThisProcess())
            return new(ReadStatus.Skipped, null, null, null);

        if (!_clipboardGate.Wait(ReadGateTimeoutMs))
            return new(ReadStatus.Retry, null, null, null);

        try
        {
            return ReadClipboardCore();
        }
        finally
        {
            _clipboardGate.Release();
        }
    }

    /// <summary>Schedules another read on the listener's message loop without blocking it.</summary>
    private void ScheduleRetry()
    {
        if (_hwnd == IntPtr.Zero || _retryAttempt >= RetryDelays.Length)
        {
            Log.Debug("The clipboard stayed locked or unreadable; skipping this change");
            _retryAttempt = 0;
            return;
        }

        var delay = RetryDelays[_retryAttempt++];
        if (SetTimer(_hwnd, TimerId, delay, IntPtr.Zero) == UIntPtr.Zero)
        {
            Log.Debug("Could not schedule a clipboard read retry");
            _retryAttempt = 0;
        }
    }

    private static ClipboardRead ReadClipboardCore()
    {
        if (!NativeMethods.OpenClipboard(IntPtr.Zero))
            return new(ReadStatus.Retry, null, null, null);

        try
        {
            var hadFiles = HasFileFormat();
            if (hadFiles && TryReadFiles(out var files))
                return new(ReadStatus.Success, null, null, files);

            if (HasImageFormat())
            {
                if (TryReadImagePng(out var png) && png.Length > 0)
                    return new(ReadStatus.Success, null, png, null);

                return new(ReadStatus.Retry, null, null, null);
            }

            var text = ReadTextCore();
            if (!string.IsNullOrEmpty(text))
                return new(ReadStatus.Success, text, null, null);

            return hadFiles
                ? new(ReadStatus.Retry, null, null, null)
                : new(ReadStatus.Success, null, null, null);
        }
        finally
        {
            NativeMethods.CloseClipboard();
        }
    }

    private static bool IsOwnedByThisProcess()
    {
        var owner = NativeMethods.GetClipboardOwner();
        return owner != IntPtr.Zero &&
               NativeMethods.GetWindowThreadProcessId(owner, out var processId) != 0 &&
               processId == Environment.ProcessId;
    }

    private static bool HasFileFormat() => IsClipboardFormatAvailable(15);

    private static bool TryReadFiles(out string[] files)
    {
        files = [];

        var handle = NativeMethods.GetClipboardData(15);
        if (handle == IntPtr.Zero)
            return false;

        var count = DragQueryFile(handle, uint.MaxValue, null, 0);
        if (count is 0 or > 10_000)
            return false;

        var paths = new List<string>((int)count);

        for (uint index = 0; index < count; index++)
        {
            var length = (int)DragQueryFile(handle, index, null, 0);
            if (length <= 0)
                continue;

            var builder = new StringBuilder(length + 1);
            if (DragQueryFile(handle, index, builder, (uint)builder.Capacity) > 0)
                paths.Add(builder.ToString());
        }

        files = [.. paths.Where(path => File.Exists(path) || Directory.Exists(path))];
        return files.Length > 0;
    }

    private static bool HasImageFormat()
    {
        if (IsClipboardFormatAvailable(2) || IsClipboardFormatAvailable(8) || IsClipboardFormatAvailable(17))
            return true;

        var png = RegisterClipboardFormat("PNG");
        return png != 0 && IsClipboardFormatAvailable(png);
    }

    private static bool TryReadImagePng(out byte[] png)
    {
        png = [];
        return TryReadPng(out png) ||
               TryReadDib(8, out png) ||
               TryReadDib(17, out png) ||
               TryReadBitmap(out png);
    }

    private static bool TryReadPng(out byte[] png)
    {
        png = [];

        var format = RegisterClipboardFormat("PNG");
        if (format == 0)
            return false;

        var handle = NativeMethods.GetClipboardData(format);
        if (handle == IntPtr.Zero)
            return false;

        var size = GlobalSize(handle).ToUInt64();
        if (size <= 8 || size > (ulong)ClipboardLimits.MaxImageBytes)
            return false;

        var pointer = NativeMethods.GlobalLock(handle);
        if (pointer == IntPtr.Zero)
            return false;

        try
        {
            var bytes = new byte[(int)size];
            Marshal.Copy(pointer, bytes, 0, bytes.Length);

            if (bytes[0] != 0x89 || bytes[1] != 0x50 || bytes[2] != 0x4E || bytes[3] != 0x47)
                return false;

            png = bytes;
            return true;
        }
        finally
        {
            NativeMethods.GlobalUnlock(handle);
        }
    }

    private static bool TryReadBitmap(out byte[] png)
    {
        png = [];

        var handle = NativeMethods.GetClipboardData(2);
        if (handle == IntPtr.Zero)
            return false;

        try
        {
            using var image = Image.FromHbitmap(handle);
            using var stream = new MemoryStream();
            image.Save(stream, ImageFormat.Png);
            png = stream.ToArray();
            return png.Length > 0;
        }
        catch (Exception)
        {
            png = [];
            return false;
        }
    }

    private static bool TryReadDib(uint format, out byte[] png)
    {
        png = [];

        var handle = NativeMethods.GetClipboardData(format);
        if (handle == IntPtr.Zero)
            return false;

        var size = GlobalSize(handle).ToUInt64();
        if (size <= 40 || size > (ulong)ClipboardLimits.MaxImageBytes)
            return false;

        var pointer = NativeMethods.GlobalLock(handle);
        if (pointer == IntPtr.Zero)
            return false;

        try
        {
            var dib = new byte[(int)size];
            Marshal.Copy(pointer, dib, 0, dib.Length);

            var headerSize = BitConverter.ToUInt32(dib, 0);
            if (headerSize < 40 || headerSize > dib.Length - 4)
                return false;

            var bitCount = BitConverter.ToUInt16(dib, 14);
            var colorsUsed = BitConverter.ToUInt32(dib, 32);
            long palette = bitCount <= 8
                ? (long)(colorsUsed == 0 ? 1u << bitCount : colorsUsed) * 4
                : 0;
            long offsetLong = 14L + headerSize + palette;
            if (offsetLong > int.MaxValue)
                return false;

            var offset = (int)offsetLong;

            using var stream = new MemoryStream(14 + dib.Length);
            stream.WriteByte((byte)'B');
            stream.WriteByte((byte)'M');
            stream.Write(BitConverter.GetBytes(14 + dib.Length));
            stream.Write(BitConverter.GetBytes(0));
            stream.Write(BitConverter.GetBytes(offset));
            stream.Write(dib);
            stream.Position = 0;

            using var image = Image.FromStream(stream);
            using var output = new MemoryStream();
            image.Save(output, ImageFormat.Png);
            png = output.ToArray();
            return png.Length > 0;
        }
        catch (Exception)
        {
            png = [];
            return false;
        }
        finally
        {
            NativeMethods.GlobalUnlock(handle);
        }
    }

    private static bool TryWriteFiles(string[] paths)
    {
        if (!NativeMethods.OpenClipboard(IntPtr.Zero))
            return false;

        var handle = IntPtr.Zero;

        try
        {
            if (!EmptyClipboard())
                return false;

            var headerSize = Marshal.SizeOf<DropFiles>();
            var characters = paths.Sum(path => path.Length + 1) + 1;
            var size = headerSize + characters * 2;

            handle = GlobalAlloc(GmemMoveable, (UIntPtr)size);
            if (handle == IntPtr.Zero)
                return false;

            var pointer = NativeMethods.GlobalLock(handle);
            if (pointer == IntPtr.Zero)
            {
                GlobalFree(handle);
                return false;
            }

            try
            {
                Marshal.StructureToPtr(new DropFiles
                {
                    pFiles = (uint)headerSize,
                    fWide = 1
                }, pointer, false);

                var offset = IntPtr.Add(pointer, headerSize);

                foreach (var path in paths)
                {
                    var bytes = Encoding.Unicode.GetBytes(path + '\0');
                    Marshal.Copy(bytes, 0, offset, bytes.Length);
                    offset = IntPtr.Add(offset, bytes.Length);
                }

                Marshal.WriteInt16(offset, 0);
            }
            finally
            {
                NativeMethods.GlobalUnlock(handle);
            }

            if (SetClipboardData(15, handle) == IntPtr.Zero)
                return false;

            handle = IntPtr.Zero;
            return true;
        }
        finally
        {
            if (handle != IntPtr.Zero)
                GlobalFree(handle);

            NativeMethods.CloseClipboard();
        }
    }

    private static bool TryWriteImage(byte[] png)
    {
        using var stream = new ReadOnlyMemoryStream(png);
        using var source = Image.FromStream(stream);
        using var bitmap = new Bitmap(source);

        using var bitmapStream = new MemoryStream();
        bitmap.Save(bitmapStream, ImageFormat.Bmp);
        var bmp = bitmapStream.ToArray();
        if (bmp.Length <= 14)
            return false;

        var dib = bmp[14..];

        if (!NativeMethods.OpenClipboard(IntPtr.Zero))
            return false;

        var pngFormat = RegisterClipboardFormat("PNG");
        var pngHandle = IntPtr.Zero;
        var dibHandle = IntPtr.Zero;

        try
        {
            if (!EmptyClipboard())
                return false;

            var wrote = false;

            if (pngFormat != 0)
            {
                pngHandle = GlobalAlloc(GmemMoveable, (UIntPtr)png.Length);
                if (pngHandle != IntPtr.Zero)
                {
                    var pointer = NativeMethods.GlobalLock(pngHandle);
                    if (pointer != IntPtr.Zero)
                    {
                        Marshal.Copy(png, 0, pointer, png.Length);
                        NativeMethods.GlobalUnlock(pngHandle);
                    }

                    if (SetClipboardData(pngFormat, pngHandle) != IntPtr.Zero)
                    {
                        pngHandle = IntPtr.Zero;
                        wrote = true;
                    }
                }
            }

            // CF_DIB is the format every Windows application understands; the PNG format above is
            // only a convenience for modern apps. A plain CF_BITMAP handle was not readable by
            // System.Windows.Forms.Clipboard.GetImage on this machine.
            dibHandle = GlobalAlloc(GmemMoveable, (UIntPtr)dib.Length);
            if (dibHandle != IntPtr.Zero)
            {
                var pointer = NativeMethods.GlobalLock(dibHandle);
                if (pointer != IntPtr.Zero)
                {
                    Marshal.Copy(dib, 0, pointer, dib.Length);
                    NativeMethods.GlobalUnlock(dibHandle);
                }

                if (SetClipboardData(8, dibHandle) != IntPtr.Zero)
                {
                    dibHandle = IntPtr.Zero;
                    wrote = true;
                }
            }

            return wrote;
        }
        finally
        {
            if (pngHandle != IntPtr.Zero)
                GlobalFree(pngHandle);
            if (dibHandle != IntPtr.Zero)
                GlobalFree(dibHandle);

            NativeMethods.CloseClipboard();
        }
    }

    private static string? ReadTextCore()
    {
        var handle = NativeMethods.GetClipboardData(NativeMethods.CfUnicodeText);
        if (handle == IntPtr.Zero)
            return null;

        var pointer = NativeMethods.GlobalLock(handle);
        if (pointer == IntPtr.Zero)
            return null;

        try
        {
            return Marshal.PtrToStringUni(pointer);
        }
        finally
        {
            NativeMethods.GlobalUnlock(handle);
        }
    }

    private static bool TryWriteText(string text)
    {
        if (!NativeMethods.OpenClipboard(IntPtr.Zero))
            return false;

        var handle = IntPtr.Zero;

        try
        {
            if (!EmptyClipboard())
                return false;

            var bytes = Encoding.Unicode.GetBytes(text + '\0');
            handle = GlobalAlloc(GmemMoveable, (UIntPtr)bytes.Length);
            if (handle == IntPtr.Zero)
                return false;

            var pointer = NativeMethods.GlobalLock(handle);
            if (pointer == IntPtr.Zero)
            {
                GlobalFree(handle);
                return false;
            }

            try
            {
                Marshal.Copy(bytes, 0, pointer, bytes.Length);
            }
            finally
            {
                NativeMethods.GlobalUnlock(handle);
            }

            if (SetClipboardData(NativeMethods.CfUnicodeText, handle) != IntPtr.Zero)
            {
                handle = IntPtr.Zero;
                return true;
            }

            return false;
        }
        finally
        {
            if (handle != IntPtr.Zero)
                GlobalFree(handle);

            NativeMethods.CloseClipboard();
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool EmptyClipboard();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern UIntPtr SetTimer(IntPtr hWnd, UIntPtr nIDEvent, uint uElapse, IntPtr lpTimerFunc);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool KillTimer(IntPtr hWnd, UIntPtr uIDEvent);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetClipboardData(uint format, IntPtr memory);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalFree(IntPtr memory);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint RegisterClipboardFormat(string format);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsClipboardFormatAvailable(uint format);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint DragQueryFile(IntPtr drop, uint fileIndex, StringBuilder? fileName, uint length);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UIntPtr GlobalSize(IntPtr memory);

    [StructLayout(LayoutKind.Sequential)]
    private struct DropFiles
    {
        public uint pFiles;
        public int x;
        public int y;
        public int fNC;
        public int fWide;
    }
}