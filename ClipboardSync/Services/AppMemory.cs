using System.Diagnostics;
using System.Runtime;
using System.Runtime.InteropServices;
using Serilog;

namespace ClipboardSync.Services;

/// <summary>
///     Gives memory back to the system at the moments the app is idle: a copied image, a data block
///     built for the interface and a blob read for delivery all leave short-lived buffers behind,
///     and the web view has a process of its own, so this only trims what this process hoards.
/// </summary>
internal static partial class AppMemory
{
    /// <summary>How long the window has to stay hidden before the background trim runs.</summary>
    private static readonly TimeSpan IdleDelay = TimeSpan.FromSeconds(10);

    private static readonly Lock Gate = new();
    private static CancellationTokenSource? _pendingTrim;

    /// <summary>
    ///     Schedules one background trim after the window has stayed hidden for a while. Showing the
    ///     window again cancels it, so a quick hide-and-show never pauses for a collection or faults
    ///     the pages back in. A repeated hide collapses into the same pending trim.
    /// </summary>
    public static void TrimWhenIdle()
    {
        CancellationTokenSource current;
        CancellationTokenSource? previous;

        lock (Gate)
        {
            previous = _pendingTrim;
            current = new();
            _pendingTrim = current;
        }

        previous?.Cancel();

        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(IdleDelay, current.Token).ConfigureAwait(false);

                // The window is out of view: give pages back with a non-blocking collection instead
                // of the aggressive compacting trim reserved for an explicit request.
                TrimBackground();
            }
            catch (OperationCanceledException)
            {
                // The window came back before the delay ended.
            }
            catch (Exception ex)
            {
                Log.Debug(ex, "Could not trim the heap");
            }
            finally
            {
                lock (Gate)
                {
                    if (ReferenceEquals(_pendingTrim, current))
                        _pendingTrim = null;
                }

                current.Dispose();
            }
        });
    }

    /// <summary>Cancels a trim that was scheduled while the window was hidden.</summary>
    public static void KeepActive()
    {
        CancellationTokenSource? pending;

        lock (Gate)
        {
            pending = _pendingTrim;
            _pendingTrim = null;
        }

        pending?.Cancel();
    }

    /// <summary>
    ///     Collects every generation, the large object heap included, and hands the unused pages back
    ///     to the system. Only use this for an explicit trim; background trims stay non-blocking.
    /// </summary>
    public static void Trim() =>
        Collect(new(GCCollectionMode.Aggressive, Blocking: true, Compacting: true,
            WaitForFinalizers: true, CompactLargeObjectHeap: true));

    private static void TrimBackground() =>
        Collect(new(GCCollectionMode.Optimized, Blocking: false, Compacting: false,
            WaitForFinalizers: false, CompactLargeObjectHeap: false));

    private static void Collect(TrimPlan plan)
    {
        if (plan.CompactLargeObjectHeap)
            GCSettings.LargeObjectHeapCompactionMode = GCLargeObjectHeapCompactionMode.CompactOnce;

        GC.Collect(GC.MaxGeneration, plan.Mode, plan.Blocking, plan.Compacting);

        if (plan.WaitForFinalizers)
        {
            GC.WaitForPendingFinalizers();
            GC.Collect(GC.MaxGeneration, plan.Mode, plan.Blocking, plan.Compacting);
        }

        ReleasePages();
    }

    /// <summary>
    ///     Asks Windows to drop the pages it does not need. They stay owned by the process and are
    ///     faulted back on demand, so this trims the working set rather than freeing the memory.
    /// </summary>
    private static void ReleasePages()
    {
        if (!OperatingSystem.IsWindows())
            return;

        using var process = Process.GetCurrentProcess();
        Try.Run(() => SetProcessWorkingSetSize(process.Handle, -1, -1))
            .OnFailure(ex => Log.Debug(ex, "Could not trim the working set"));
    }

    private readonly record struct TrimPlan(
        GCCollectionMode Mode,
        bool Blocking,
        bool Compacting,
        bool WaitForFinalizers,
        bool CompactLargeObjectHeap);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetProcessWorkingSetSize(IntPtr process, nint minimum, nint maximum);
}
