// No UI or phone. Only the evidence sequence used after a failed UIA read.
using System;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using Asa;

internal static class PhoneClosure
{
    static int cases;
    static void Check(bool expected, int calls, string handles, string states, int maxProbes = 5)
    {
        int n = 0, reads = 0;
        bool result = Linphone.ClosedAfterRefresh(
            () => handles[n] == '-',
            () =>
            {
                reads++;
                switch (states[n])
                {
                    case 'i': return true;
                    case 's': throw new ElementNotAvailableException();
                    case 'c': throw new COMException();
                    case 'e': throw new InvalidOperationException();
                    default: return false;
                }
            },
            ms => { if (ms != 180 || ++n >= handles.Length) throw new Exception("Unexpected wait"); }, maxProbes);
        if (result != expected || reads != calls) throw new Exception("Observation mismatch: " + handles + states);
        cases++;
    }

    public static void Main()
    {
        Check(true, 2, "--", "ii");            // fresh double confirmation
        Check(true, 2, "++--", "..ii");        // delayed HWND destruction
        Check(true, 4, "----", "isii");        // stale UIA resets the confirmation
        Check(true, 3, "---", "cii");          // transient COM read failure
        Check(false, 0, "+++++", ".....");     // hidden or renamed window
        Check(false, 1, "-+", "i.");           // HWND reused
        Check(false, 2, "--", "ix");           // another active call or conflicting state
        Check(false, 1, "-", "e");             // failed fresh validation
        Check(false, 5, "-----", "ssssi");     // a single idle read never suffices
        // A handset hangup can remove End before Qt destroys its call HWND.
        Check(true, 2, "++++++++++--", "..........ii", 16);
        Check(false, 0, "++++++++++++++++", "................", 16);
        Check(false, 1, "++++++++++-+", "..........i.", 16);
        Check(false, 1, "++++++++++-", "..........x", 16);
        int probes = 0;
        if (Linphone.ClosedAfterRefresh(() => ++probes == 1, () => true,
            ms => { throw new Exception("Reused handle was not rejected"); }))
            throw new Exception("Handle became live while checking idle");
        Console.WriteLine("Phone closure checks: {0} passed", cases + 1);
    }
}
