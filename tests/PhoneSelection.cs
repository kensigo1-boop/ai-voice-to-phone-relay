// Synthetic values only. No process discovery, UI Automation, SIP, or network calls.
using System;
using System.Windows;
using L = Asa.Linphone;

internal static class PhoneSelection
{
    const string Name = "Demo A";
    static int cases;

    static L.Evidence Row(int n, bool selected)
    {
        return new L.Evidence {
            Name = Name, ButtonId = "button." + n, ItemId = "item." + n,
            ItemName = "Outgoing " + Name + " | 08:10", ItemHelp = "demo",
            ButtonBounds = new Rect(212, n * 56 + 10, 36, 36),
            ItemBounds = new Rect(0, n * 56, 210, 56),
            Adjacent = true, Selectable = true, Selected = selected
        };
    }

    static L.Selection Pick(L.Selection prior, params L.Evidence[] rows)
    {
        return L.Choose(Name, 42, 123, rows, prior);
    }

    static void Expect(bool ok, string reason)
    {
        if (!ok) throw new Exception(reason);
        cases++;
    }

    static void Reject(string reason, Action run)
    {
        try { run(); }
        catch (InvalidOperationException) { cases++; return; }
        throw new Exception("Should reject: " + reason);
    }

    static void Corrupt(string reason, Action<L.Evidence> mutate)
    {
        var row = Row(2, true);
        mutate(row);
        Reject(reason, () => Pick(null, Row(1, false), row));
    }

    static void HistoryCannotDial(L phone)
    {
        // A past expiry and a cancellation callback remain a safety net if
        // this guard regresses. Require the rejection before any UIA discovery.
        bool cancelled = false;
        try { phone.Dial(Name, DateTime.UtcNow.AddDays(-1), () => { cancelled = true; return true; }); }
        catch (InvalidOperationException ex)
        {
            Expect(!cancelled && ex.Message == L.ContactRequired, "refuse history before dispatch");
            return;
        }
        throw new Exception("A history pin must never dial");
    }

    static void LiveContactOnly()
    {
        var one = Row(1, false);
        var two = Row(2, false);
        var entries = L.BuildChoices(42, 123, new[] { one, two });
        Expect(entries.Length == 2 && one.SameRow(Row(1, false)), "recycled row can look identical");
        HistoryCannotDial(new L(entries[0]));
        HistoryCannotDial(new L(entries[1]));
        HistoryCannotDial(new L(L.BuildChoices(42, 123, new[] { one })[0]));
        HistoryCannotDial(new L());
        var a = new L.ContactChoice(Name, "sip:a@example.invalid", "button", "header", "root", 42, 99, 123);
        var b = new L.ContactChoice(Name, "sip:b@example.invalid", "button", "header", "root", 42, 99, 123);
        Expect(a.Matches(a) && !a.Matches(b), "same contact UI and name cannot authorize a different SIP address");
    }

    static void Panel()
    {
        var first = Row(1, false);
        var second = Row(2, false);
        second.ItemName = "Private heading - " + Name + " - Yesterday | 09:15 - Unrelated text";
        second.ItemHelp = "secret";
        var fresh = Row(2, false);
        fresh.ItemName = second.ItemName;
        fresh.ItemHelp = second.ItemHelp;
        var choices = L.BuildChoices(42, 123, new[] { second, first });
        Expect(choices.Length == 2, "explicit choices without Qt selection");
        var choice = choices[1];
        Expect(choice.ToString() == "上から2件目　昨日 09:15　" + Name, "local label only");
        Expect(choice.Name == Name, "recipient name only");
        Expect(choices[0].Pin.Row == first, "sorted visual order");
        Expect(L.VerifyChoice(Name, 42, 123, new[]{fresh,first}, choice.Pin).Row == fresh, "explicit and no Qt selection");
        Reject("no implicit pin", () => Pick(null, first, fresh));
        Reject("non-explicit old pin cannot bypass deselection", () =>
            Pick(Pick(null, first, Row(2, true)), first, Row(2, false)));
        Reject("changed process", () => L.VerifyChoice(Name, 41, 123, new[]{first,fresh}, choice.Pin));
        Reject("same id and new process", () => L.VerifyChoice(Name, 42, 124, new[]{first,fresh}, choice.Pin));
        Reject("mismatched display name", () => L.VerifyChoice("Other", 42, 123, new[]{first,fresh}, choice.Pin));
        Reject("no panel selection", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, null));
        Reject("panel choice lost", () => L.VerifyChoice(Name, 42, 123, new[]{first}, choice.Pin));
        Reject("changed item", () => L.VerifyChoice(Name, 42, 123, new[]{first,Row(2,false)}, choice.Pin));
        Reject("previous position no longer matches", () =>
            L.VerifyChoice(Name, 42, 123, new[]{fresh,Row(3,false)}, choice.Pin));
        fresh.Selected = true;
        Expect(L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin).Row == fresh, "UIA agrees");
        first.Selected = true;
        Reject("two selections", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin));
        fresh.Selected = false;
        Reject("UIA conflicts", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin));
        Expect(L.BuildChoices(42, 123, new[]{first,fresh}).Length == 1, "hide conflicting choice");
        first.Selected = false;
        fresh.Selectable = false;
        Reject("unreadable selection", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin));
        fresh.Selectable = true;
        fresh.ItemHelp = "changed";
        Reject("metadata changed", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin));
        fresh.ItemHelp = second.ItemHelp;
        fresh.ItemBounds = first.ItemBounds;
        Reject("different geometry pairing", () => L.VerifyChoice(Name, 42, 123, new[]{first,fresh}, choice.Pin));
        var alone = L.BuildChoices(42, 123, new[]{first})[0];
        Expect(L.VerifyChoice(Name, 42, 123, new[]{first}, alone.Pin).Row == first, "single pin");
        Reject("explicit duplicate became single", () => L.VerifyChoice(Name,42,123,new[]{first},choices[0].Pin));
        first.ItemName = Name + " - 2026/12/27 | 00:06 - should not show";
        Expect(L.VisibleStamp(first) == "2026/12/27 00:06", "numeric date");
        first.ItemName = Name + " - Today | 00:05 - should not show";
        Expect(L.VisibleStamp(first) == "今日 00:05", "today");
        first.ItemName = Name + " - 26 December 2026 | 23:15";
        Expect(L.VisibleStamp(first) == "26 December 2026 23:15", "month name");
        first.ItemName = Name + " - 25:81 - private";
        Expect(L.BuildChoices(42, 123, new[]{first}).Length == 0, "unreadable timestamp");
        first.ItemName = Name + " - Today | 00:05 - Yesterday | 12:15";
        Expect(L.VisibleStamp(first) == null, "ambiguous time");
    }

    public static void Main()
    {
        var a = Row(1, false);
        var b = Row(2, true);
        var one = Pick(null, a);
        Expect(!one.Multiple && one.Row == a, "single");
        var pin = Pick(null, a, b);
        Expect(pin.Multiple && pin.Row == b, "explicit selection");
        Expect(Pick(pin, b, a).Row == b, "order is not authority");
        Expect(Pick(pin, Row(1, false), Row(2, true)).Row.ButtonId == b.ButtonId, "stable refresh");
        Reject("not found", () => Pick(null));
        Reject("no selection", () => Pick(null, a, Row(2, false)));
        Reject("two selections", () => Pick(null, Row(1, true), b));
        Reject("changed selection", () => Pick(pin, Row(1, true), Row(2, false)));
        Reject("multiple became single", () => Pick(pin, b));
        Reject("single became multiple", () => Pick(one, a, b));
        Reject("restarted same process id", () => L.Choose(Name, 42, 124, new[] {a,b}, pin));
        Reject("changed process", () => L.Choose(Name, 43, 123, new[] {a,b}, pin));
        Reject("another call record", () => Pick(pin, a, Row(3, true)));
        var changed = Row(2, true);
        changed.ItemName += " changed";
        Reject("reused controls", () => Pick(pin, a, changed));
        changed = Row(2, true);
        changed.ItemHelp = "changed";
        Reject("changed description", () => Pick(pin, a, changed));
        changed = Row(2, true);
        changed.ButtonId = "newButton";
        Reject("new button", () => Pick(pin, a, changed));
        changed = Row(2, true);
        changed.ItemId = "newItem";
        Reject("new item", () => Pick(pin, a, changed));
        Corrupt("case mismatch", x => x.Name = "demo a");
        Corrupt("wrong display label", x => x.ItemName = "Demo AB");
        Corrupt("missing display label", x => x.ItemName = null);
        Corrupt("different letter case in history", x => x.ItemName = "DEMO A");
        Corrupt("no selection pattern", x => x.Selectable = false);
        Corrupt("unverified siblings", x => x.Adjacent = false);
        Corrupt("missing button id", x => x.ButtonId = "");
        Corrupt("reused button id", x => x.ButtonId = a.ButtonId);
        Corrupt("missing item id", x => x.ItemId = null);
        Corrupt("reused item id", x => x.ItemId = a.ItemId);
        Corrupt("cross-reused id", x => x.ItemId = a.ButtonId);
        Corrupt("no rectangle", x => x.ItemBounds = Rect.Empty);
        Corrupt("wrong row", x => x.ButtonBounds = a.ButtonBounds);
        Corrupt("overlapping siblings", x => { x.ButtonBounds = a.ButtonBounds; x.ItemBounds = a.ItemBounds; });
        Panel();
        LiveContactOnly();
        Console.WriteLine("Phone selection: {0} passed (synthetic only)", cases);
    }
}
