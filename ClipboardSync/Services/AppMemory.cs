using System.Diagnostics;
using System.Runtime.InteropServices;
using Serilog;

namespace ClipboardSync.Services;

/// <summary>
///     Hands memory back to the system while the app is out of sight. A copied image, a data block
///     built for the interface and a blob read for delivery all leave short-lived buffers behind,
///     and the runtime is happy to keep them while the machine has free memory.
/// </summary>
internal static partial class AppMemory
{
    /// <summary>
    ///     The heap level worth collecting. Below it a collection would cost time and give nothing
    ///     back, which is most of the time for a clipboard app.
    /// </summary>
    private const long Bloated = 96 * 1024 * 1024;

    /// <summary>
    ///     Collects in the background when the heap is over its budget. It runs on a worker thread,
    ///     so the pause is never the interface's, and it never blocks the caller.
    /// </summary>
    public static void TrimIfBloated() => _ = Task.Run(() =>
    {
        var heap = GC.GetTotalMemory(false);

        if (heap < Bloated)
            return;

        Log.Debug("Reclaiming a {Size} MB heap", heap / 1024 / 1024);

        // A background collection keeps the pause short; compacting the large object heap is left to
        // the runtime, which does it on its own schedule.
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Optimized, false, false);
        ReleasePages();
    });

    /// <summary>
    ///     Asks Windows to drop the pages it does not need. They stay owned by the process and are
    ///     faulted back on demand, so this trims the working set rather than freeing the memory.
    /// </summary>
    private static void ReleasePages()
    {
        if (!OperatingSystem.IsWindows())
            return;

        using var process = Process.GetCurrentProcess();
        SetProcessWorkingSetSize(process.Handle, -1, -1);
    }

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetProcessWorkingSetSize(IntPtr process, nint minimum, nint maximum);
}
