using System;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Automation;

namespace Asa
{
    public sealed partial class Linphone
    {
        // This object stays in the Windows process. Only a non-address display
        // name is visible to the extension. Never log any field of the pin.
        internal sealed class ContactChoice
        {
            internal readonly string Name, Address, ButtonId, HeaderId, RootId;
            internal readonly int Pid, Window;
            internal readonly long Started;
            internal ContactChoice(string name, string address, string button, string header, string root,
                int pid, int window, long started)
            {
                Name = name; Address = address; ButtonId = button; HeaderId = header; RootId = root;
                Pid = pid; Window = window; Started = started;
            }
            public override string ToString() { return "登録済み連絡先　" + Name; }
            internal bool Matches(ContactChoice c)
            {
                return c != null && c.Name == Name && c.Address == Address && ButtonId != null &&
                    c.ButtonId == ButtonId && HeaderId != null && c.HeaderId == HeaderId &&
                    RootId != null && c.RootId == RootId && c.Pid == Pid && c.Window == Window && c.Started == Started;
            }
        }
        readonly ContactChoice contact;
        internal Linphone(ContactChoice chosen)
        {
            if (chosen == null) throw new ArgumentNullException("chosen");
            contact = chosen;
        }
        const string CardIssue = "Linphone の Contacts で自分の連絡先を開き、SIP アドレスが1件だけ表示されているか確認してください。";
        const string CardChanged = "連絡先の画面か宛先が変わりました。本人の連絡先を開き、補助ツールで再接続してください。";
        const string DirectPrefix = "Call address ";
        internal static bool SupportedAddress(string value)
        {
            return value != null && value.Length <= 254 &&
                Regex.IsMatch(value, @"\Asip:[A-Za-z0-9_+.\-]{1,96}@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+\z", RegexOptions.CultureInvariant);
        }

        // Bind to the address-specific voice control under the open contact's
        // details. The generic Call, video and history controls are never used.
        static ContactChoice Card(Desktop desk, out AutomationElement action)
        {
            action = null;
            var main = desk.Main();
            if (main.Current.IsOffscreen || !main.Current.IsEnabled) throw new Problem(CardIssue);
            var buttons = desk.EnsureIdle(main);
            var addresses = buttons.Where(b => b.Current.Name.StartsWith(DirectPrefix, StringComparison.Ordinal)).ToArray();
            var details = buttons.Where(b => b.Current.AutomationId.EndsWith(".contactDetailExpandButton", StringComparison.Ordinal)
                && b.Current.Name == "Shrink Contact details").ToArray();
            if (addresses.Length == 0 && details.Length == 0) return null;
            if (addresses.Length != 1 || details.Length != 1) throw new Problem(CardIssue);
            var b1 = addresses[0];
            var addr = b1.Current.Name.Substring(DirectPrefix.Length);
            if (!SupportedAddress(addr) || Invoker(b1) == null || !b1.Current.AutomationId.Contains(".RoundButton_QMLTYPE_"))
                throw new Problem(CardIssue);
            var walker = TreeWalker.ControlViewWalker;
            var card = walker.GetParent(details[0]);
            var root = RuntimeKey(card);
            var parent = walker.GetParent(b1);
            var pane = walker.GetParent(parent);
            if (root == null || card.Current.ProcessId != desk.Pid ||
                !pane.Current.AutomationId.Contains(".RoundedPane_QMLTYPE_") ||
                RuntimeKey(walker.GetParent(pane)) != root) throw new Problem(CardIssue);
            var calls = buttons.Where(b => b.Current.Name == "Call").ToArray();
            if (calls.Length != 1) throw new Problem(CardIssue);
            var header = walker.GetParent(calls[0]);
            var title = walker.GetPreviousSibling(calls[0]);
            if (title == null || RuntimeKey(walker.GetParent(header)) != root ||
                title.Current.ProcessId != desk.Pid || title.Current.IsOffscreen ||
                !title.Current.AutomationId.Contains(".Text_QMLTYPE_")) throw new Problem(CardIssue);
            string name = title.Current.Name;
            if (!Valid(name) || name.Contains("@") || name.IndexOf("sip:",StringComparison.OrdinalIgnoreCase)>=0)
                throw new Problem(CardIssue);
            // A contact's Options button is shown only on hover. Bind the stable
            // contact row instead, along with the already verified card, exact
            // address-specific action and process/window/runtime pin below.
            var rows = main.FindAll(TreeScope.Descendants, new PropertyCondition(
                AutomationElement.ControlTypeProperty, ControlType.ListItem)).Cast<AutomationElement>()
                .Where(r => r.Current.ProcessId == desk.Pid && !r.Current.IsOffscreen &&
                    r.Current.AutomationId.EndsWith(".contactRow", StringComparison.Ordinal) &&
                    r.Current.Name == name).Where(r => {
                        var group = walker.GetParent(r);
                        if (group == null || !group.Current.AutomationId.Contains(".ContactListItem_QMLTYPE_")) return false;
                        var list = walker.GetParent(group);
                        return list != null && list.Current.ProcessId == desk.Pid &&
                            list.Current.ControlType == ControlType.List &&
                            (list.Current.Name == "Contacts" || list.Current.Name == "Favorites");
                    }).ToArray();
            if (rows.Length != 1) throw new Problem(CardIssue);
            var buttonId = RuntimeKey(b1);
            var headerId = RuntimeKey(title);
            if (buttonId == null || headerId == null || b1.Current.Name != DirectPrefix + addr || title.Current.Name != name)
                throw new Problem(CardChanged);
            action = b1;
            return new ContactChoice(name, addr, buttonId, headerId, root, desk.Pid, main.Current.NativeWindowHandle, desk.Started);
        }
        internal static ContactChoice CurrentContact()
        {
            return Read(() => { AutomationElement ignored; return Card(new Desktop(), out ignored); });
        }
        InvokePattern PrepareContact(string name, Desktop desk)
        {
            AutomationElement button;
            var current = Card(desk, out button);
            if (contact.Name != name || !contact.Matches(current)) throw new Problem(CardChanged);
            var invoke = Invoker(button);
            if (invoke == null || button.Current.Name != DirectPrefix + contact.Address ||
                RuntimeKey(button) != contact.ButtonId) throw new Problem(CardChanged);
            return invoke;
        }
    }
}
