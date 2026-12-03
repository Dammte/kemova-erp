import { beforeEach, describe, expect, it } from "vitest";
import { EMPTY_DRAFT, type IntakeState } from "./intake";
import { DRAFT_TTL_MS, agoText, draftKey, hasContent, loadDraft, restore, saveDraft } from "./intakeDraft";

const EMPTY: IntakeState = {
  client: null,
  device: null,
  faults: [],
  faultNotes: "",
  physicalCondition: "",
  accessories: "",
  priority: "medium",
  observations: "",
  lines: [],
  draft: EMPTY_DRAFT,
  deposit: null,
  method: null,
  waivesQuote: false,
};

beforeEach(() => window.localStorage.clear());

describe("intake drafts", () => {
  it("keeps only a form with something typed", () => {
    expect(hasContent(EMPTY)).toBe(false);
    expect(hasContent({ ...EMPTY, priority: "urgent" })).toBe(false);
    expect(hasContent({ ...EMPTY, faultNotes: "no carga" })).toBe(true);
    saveDraft(window.localStorage, "u1", EMPTY);
    expect(window.localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("is one per user and forgotten after a day", () => {
    const now = 1_000_000_000;
    saveDraft(window.localStorage, "u1", { ...EMPTY, faultNotes: "no carga" }, now);
    expect(loadDraft(window.localStorage, "u2", now)).toBeNull();
    expect(loadDraft(window.localStorage, "u1", now + 60_000)?.state.faultNotes).toBe("no carga");
    expect(loadDraft(window.localStorage, "u1", now + DRAFT_TTL_MS + 1)).toBeNull();
    expect(window.localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("drops a draft that cannot be read", () => {
    window.localStorage.setItem(draftKey("u1"), "{roto");
    expect(loadDraft(window.localStorage, "u1")).toBeNull();
    expect(window.localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("gives the restored lines new keys", () => {
    const lines = [{ key: "line-999", description: "Funda", price: 10 }];
    const back = restore({ savedAt: 0, state: { ...EMPTY, lines } });
    expect(back.lines[0]).toMatchObject({ description: "Funda", price: 10 });
    expect(back.lines[0].key).not.toBe("line-999");
  });

  it("says how long ago it was written", () => {
    expect(agoText(0, 20_000)).toBe("hace un momento");
    expect(agoText(0, 10 * 60_000)).toBe("hace 10 min");
    expect(agoText(0, 3 * 3_600_000)).toBe("hace 3 h");
  });
});
