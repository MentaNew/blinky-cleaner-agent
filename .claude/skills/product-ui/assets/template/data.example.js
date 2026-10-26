/* EXAMPLE DATA: shape reference only. Replace with the project's export (data.js).
   The app shows a banner while _example is true. */
window.APPDATA = {
  _example: true,
  generated_at: "2026-01-01T00:00:00Z",
  workspaces: {
    main: {
      label: "Example workspace",
      rows: [
        { id: "REQ-001", who: "requester-001@example.org", received_at: "2026-01-05T09:00:00Z", ref_at: "2026-01-20T12:00:00Z",
          claim: "DONE", status: "FAILED", text: "Example input text from the requester.",
          children: [
            { id: "rec-a1", type: "type_a", required: "Delete", state: "PRESENT", ok: false, ev: "ev-01" },
            { id: "rec-b1", type: "type_b", required: "Delete", state: "ABSENT", ok: true, ev: "ev-02" },
          ],
          steps: [
            { no: 1, phase: "FINDING", op: "Record still present", target: "rec-a1", ev: "ev-01" },
            { no: 2, phase: "REMEDIATION", op: "Delete record", target: "rec-a1", ev: "" },
            { no: 3, phase: "VERIFICATION", op: "Verify absent", target: "rec-a1", ev: "" },
          ],
          notes: [{ kind: "Needs review", text: "Example note explaining where the check held back.", warn: true }] },
        { id: "REQ-002", who: "requester-002@example.org", received_at: "2026-01-09T10:30:00Z", ref_at: "2026-01-25T12:00:00Z",
          claim: "DONE", status: "PASSED", text: "Example input text.",
          children: [{ id: "rec-c2", type: "type_c", required: "Retain", state: "PRESENT", ok: true, ev: "ev-03" }],
          steps: [{ no: 1, phase: "VERIFICATION", op: "Verify retained", target: "rec-c2", ev: "ev-03" }], notes: [] },
        { id: "REQ-003", who: "requester-003@example.org", received_at: "2026-02-02T08:15:00Z", ref_at: "2026-02-28T12:00:00Z",
          claim: "PARTIAL", status: "FAILED", text: "Example input text.",
          children: [{ id: "rec-b3", type: "type_b", required: "Redact", state: "IDENTIFIABLE", ok: false, ev: "ev-04" }],
          steps: [{ no: 1, phase: "FINDING", op: "Identifiers still exposed", target: "rec-b3", ev: "ev-04" },
                  { no: 2, phase: "REMEDIATION", op: "Redact identifiers", target: "rec-b3", ev: "" },
                  { no: 3, phase: "VERIFICATION", op: "Verify redacted", target: "rec-b3", ev: "" }], notes: [] },
        { id: "REQ-004", who: "requester-004@example.org", received_at: "2026-02-11T14:00:00Z", ref_at: "2026-02-20T12:00:00Z",
          claim: "NOT_STARTED", status: "OUT_OF_SCOPE", text: "Example input that is not in scope.", children: [], steps: [], notes: [] },
      ],
    },
  },
  evidence: {
    "ev-01": { kind: "log", t: "2026-01-18T00:00:00Z", text: "example log line mentioning rec-a1 state=PRESENT" },
    "ev-02": { kind: "db", t: "2026-01-19T00:00:00Z", text: "example snapshot: rec-b1 not found" },
    "ev-03": { kind: "record", t: "2026-01-24T00:00:00Z", text: "{\"id\": \"rec-c2\", \"state\": \"PRESENT\"}" },
    "ev-04": { kind: "record", t: "2026-02-27T00:00:00Z", text: "{\"id\": \"rec-b3\", \"email\": \"(still present)\"}" },
  },
};
