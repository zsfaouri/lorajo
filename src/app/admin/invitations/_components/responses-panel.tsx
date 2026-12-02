"use client";

import { useEffect, useMemo } from "react";

import { LIST_LABEL, guestsTotal, splitResponses, type ResponseList } from "@/lib/invite-responses";
import { formatDateTime, secondaryBtn, type InviteEventRow, type InviteeRow } from "./shared";

export type { ResponseList };

/**
 * Explicit lists of who is attending, who is not and who has not answered.
 * Fed by the same 10 second refresh as the rest of the page, so a tap on the
 * guest's phone shows up here within seconds.
 */
export function ResponsesPanel({
  event,
  invitees,
  active,
  onActiveChange,
}: {
  event: InviteEventRow;
  invitees: InviteeRow[];
  active: ResponseList;
  onActiveChange: (list: ResponseList) => void;
}) {
  const lists = useMemo(() => splitResponses(invitees), [invitees]);
  const list = lists[active];
  const total = guestsTotal(lists.YES);

  // Print only the list: a body attribute switches the print stylesheet on (see globals.css).
  useEffect(() => {
    const clear = () => document.body.removeAttribute("data-print-list");
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("afterprint", clear);
      clear();
    };
  }, []);

  function printList() {
    document.body.setAttribute("data-print-list", active.toLowerCase());
    // Give the browser one frame to apply the attribute before the print dialog opens.
    window.setTimeout(() => {
      window.print();
      // Fallback for browsers that do not fire afterprint.
      window.setTimeout(() => document.body.removeAttribute("data-print-list"), 1000);
    }, 50);
  }

  const tabLabel = (key: ResponseList) =>
    key === "YES" ? `Attending (${lists.YES.length}), guests total ${total}` : `${LIST_LABEL[key]} (${lists[key].length})`;

  return (
    <section id="responses" className="bg-white rounded-lg shadow p-4 print-list" aria-label="Responses">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 print-hide">
        <h2 className="text-lg font-semibold text-gray-900">Responses</h2>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/admin/invitations/events/${event.id}/export?rsvp=${active}`} className={secondaryBtn}>
            Export CSV ({LIST_LABEL[active]})
          </a>
          <button type="button" onClick={printList} className={secondaryBtn}>
            Print list
          </button>
        </div>
      </div>

      <div role="tablist" aria-label="Response lists" className="flex flex-wrap gap-2 mb-3 print-hide">
        {(["YES", "NO", "PENDING"] as const).map((key) => {
          const on = key === active;
          return (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={on}
              onClick={() => onActiveChange(key)}
              className={`px-3 py-2 rounded text-sm font-medium border ${on ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"}`}
            >
              {tabLabel(key)}
            </button>
          );
        })}
      </div>

      {/* Printed heading: event, list and count. */}
      <div className="hidden print-only mb-3">
        <h2 className="text-xl font-semibold">{event.title}</h2>
        <p className="text-sm">
          {tabLabel(active)}. Printed {new Date().toLocaleString("en-GB", { timeZone: "Asia/Amman" })}.
        </p>
      </div>

      {list.length === 0 ? (
        <p className="text-sm text-gray-500 py-4 text-center">
          {invitees.length === 0 ? "No guests yet." : active === "PENDING" ? "Everyone has answered." : `Nobody in the ${LIST_LABEL[active].toLowerCase()} list yet.`}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" role="tabpanel">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-3 py-2 font-medium text-gray-700 w-8">#</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700">Name</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 whitespace-nowrap">Phone</th>
                {active === "YES" && <th className="text-left px-3 py-2 font-medium text-gray-700">Guests</th>}
                <th className="text-left px-3 py-2 font-medium text-gray-700">Note</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 whitespace-nowrap">{active === "PENDING" ? "Invitation sent" : "Answered at"}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((i, idx) => (
                <tr key={i.id} className="border-b border-gray-100 align-top">
                  <td className="px-3 py-2 text-gray-500">{idx + 1}</td>
                  <td className="px-3 py-2 text-gray-900">
                    <div className="font-medium">{i.name}</div>
                    {i.email && <div className="text-xs text-gray-500">{i.email}</div>}
                  </td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap" dir="ltr">{i.phone ?? "None"}</td>
                  {active === "YES" && <td className="px-3 py-2 text-gray-900">{i.partySize}</td>}
                  <td className="px-3 py-2 text-gray-600">{i.note || "-"}</td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">
                    {active === "PENDING" ? (i.sentAt ? formatDateTime(i.sentAt) : "Not sent") : i.respondedAt ? formatDateTime(i.respondedAt) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {active === "YES" && list.length > 0 && (
        <p className="mt-2 text-sm text-gray-700">
          {list.length} attending, {total} guests in total (including the invitees themselves).
        </p>
      )}
      <p className="mt-2 text-xs text-gray-500 print-hide">
        Times are Amman local time. The lists refresh with the page every 10 seconds. Export CSV and Print list use the list that is open.
      </p>
    </section>
  );
}
