// NET-04-5: the two organizer screens. Any organizer role may open the preview; the settings page shows
// editing controls only to owners and admins (the database refuses staff anyway). Loaders are mocked,
// so this pins what the pages do with their answers.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireOrganizer = vi.fn();
const getManagedEventContext = vi.fn();
const loadMatchmakingAdmin = vi.fn();
const loadPreview = vi.fn();
const searchAttendees = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/interests/context", () => ({ getManagedEventContext: (...a: unknown[]) => getManagedEventContext(...a) }));
vi.mock("@/lib/organizer/matchmaking", () => ({
  loadMatchmakingAdmin: (...a: unknown[]) => loadMatchmakingAdmin(...a),
  loadPreview: (...a: unknown[]) => loadPreview(...a),
  searchAttendees: (...a: unknown[]) => searchAttendees(...a),
}));
vi.mock("./actions", () => ({ saveWeights: vi.fn(), pinPerson: vi.fn(), unpinPerson: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import SettingsPage from "./page";
import PreviewPage from "./preview/page";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ATTENDEE = "c0000000-0000-4000-8000-000000000006";
const events = [{ id: EVENT, name: "Sample Business Expo 2026", startsOn: "2026-12-10", status: "open" }];

const admin = (canEdit: boolean) => ({
  canEdit,
  weights: { sharedInterest: 2, offerMeetsSeek: 4, groupPair: 1 },
  pins: [{ id: "p1", attendeeId: "c10", attendeeName: "Sample Attendee 10", groupId: "f1", groupName: "Buyer" }],
  groups: [{ id: "f1", name: "Buyer" }],
  people: [{ id: "c10", name: "Sample Attendee 10", company: null, groupName: "Sponsor" }],
  peopleTruncated: false,
});

const render = async (page: (props: never) => Promise<React.ReactNode>, search: Record<string, string> = {}) =>
  renderToStaticMarkup((await page({ searchParams: Promise.resolve(search) } as never)) as React.ReactElement);

beforeEach(() => {
  vi.clearAllMocks();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000001" });
  getManagedEventContext.mockResolvedValue({ events, eventId: EVENT });
});

describe("/organize/matchmaking", () => {
  it("checks the organizer role before reading anything", async () => {
    requireOrganizer.mockRejectedValue(new Error("REDIRECT:/forbidden"));
    await expect(render(SettingsPage as never)).rejects.toThrow("REDIRECT:/forbidden");
    expect(getManagedEventContext).not.toHaveBeenCalled();
    expect(loadMatchmakingAdmin).not.toHaveBeenCalled();
  });

  it("shows owners and admins the editable weights and pin controls", async () => {
    loadMatchmakingAdmin.mockResolvedValue(admin(true));
    const html = await render(SettingsPage as never);
    expect(html).toContain("<h1");
    expect(html).toContain("Weights");
    expect(html).toContain("Featured people");
    expect(html).toContain("Save weights");
    expect(html).toContain('id="pin-person"');
    expect(html).toContain("Remove Sample Attendee 10 from Buyer");
    expect(html).toContain("Preview recommendations");
  });

  it("shows staff the same values and the pins, without any way to change them, and still offers the preview", async () => {
    loadMatchmakingAdmin.mockResolvedValue(admin(false));
    const html = await render(SettingsPage as never);
    expect(html).toContain("Only owners and admins can change the weights");
    expect(html).toContain("Only owners and admins can pin or unpin people.");
    expect(html).not.toContain("Save weights");
    expect(html).not.toContain('id="pin-person"');
    expect(html).not.toContain("Remove Sample");
    expect(html).toContain("Sample Attendee 10</span> is featured to everyone in");
    expect(html).toContain(`/organize/matchmaking/preview?event=${EVENT}`);
  });

  it("asks the loader about the signed-in user and the chosen event only", async () => {
    loadMatchmakingAdmin.mockResolvedValue(admin(true));
    await render(SettingsPage as never, { event: EVENT });
    expect(getManagedEventContext).toHaveBeenCalledWith("b0000000-0000-4000-8000-000000000001", EVENT);
    expect(loadMatchmakingAdmin).toHaveBeenCalledWith({ eventId: EVENT, userId: "b0000000-0000-4000-8000-000000000001" });
  });

  it("shows an empty state without an event, and a fixed error when loading fails", async () => {
    getManagedEventContext.mockResolvedValue({ events: [], eventId: null });
    expect(await render(SettingsPage as never)).toContain("No events yet");
    getManagedEventContext.mockResolvedValue({ events, eventId: EVENT });
    loadMatchmakingAdmin.mockRejectedValue(new Error("relation networking.secret does not exist"));
    const html = await render(SettingsPage as never);
    expect(html).toContain("Could not load the matchmaking settings");
    expect(html).not.toContain("networking.secret");
  });
});

describe("/organize/matchmaking/preview", () => {
  const preview = {
    attendee: { id: ATTENDEE, name: "Sample Attendee 06", groupName: "Buyer", hasNoTags: false },
    people: [
      { id: "c10", name: "Sample Attendee 10", company: "Sample Telco Sponsor", jobTitle: null, photoPath: null, groupId: "f3", score: 0, reasons: [], featured: true },
      { id: "c02", name: "Sample Attendee 02", company: null, jobTitle: null, photoPath: null, groupId: null, score: 20, reasons: ["Offers Payments, which you look for"] },
    ],
    groupNames: new Map([["f3", "Sponsor"]]),
    weights: { sharedInterest: 2, offerMeetsSeek: 4, groupPair: 1 },
  };

  it("works for any organizer: the same check as the settings page, no owner or admin needed", async () => {
    loadPreview.mockResolvedValue(preview);
    const html = await render(PreviewPage as never, { event: EVENT, attendee: ATTENDEE });
    expect(requireOrganizer).toHaveBeenCalled();
    expect(html).toContain("Recommended for Sample Attendee 06");
  });

  it("shows the list with Featured on top, the reasons and the scores", async () => {
    loadPreview.mockResolvedValue(preview);
    const html = await render(PreviewPage as never, { event: EVENT, attendee: ATTENDEE });
    expect(html.indexOf("Sample Attendee 10")).toBeLessThan(html.indexOf("Sample Attendee 02"));
    expect(html).toContain("Featured");
    expect(html).toContain("Offers Payments, which you look for");
    expect(html).toContain("Score 20");
    expect(html).toContain("private blocks, saves and skips are not applied");
    expect(loadPreview).toHaveBeenCalledWith({ eventId: EVENT, attendeeId: ATTENDEE });
  });

  it("explains an empty list, with and without tags", async () => {
    loadPreview.mockResolvedValue({ ...preview, people: [], attendee: { ...preview.attendee, hasNoTags: true } });
    expect(await render(PreviewPage as never, { event: EVENT, attendee: ATTENDEE })).toContain("No tags picked yet");
    loadPreview.mockResolvedValue({ ...preview, people: [] });
    expect(await render(PreviewPage as never, { event: EVENT, attendee: ATTENDEE })).toContain("No matches yet");
  });

  it("lists attendees to choose from when none is chosen, each as a link that names the action", async () => {
    searchAttendees.mockResolvedValue([{ id: ATTENDEE, name: "Sample Attendee 06", company: "Sample Clinic Group" }]);
    const html = await render(PreviewPage as never, { event: EVENT, q: "06" });
    expect(loadPreview).not.toHaveBeenCalled();
    expect(searchAttendees).toHaveBeenCalledWith({ eventId: EVENT, term: "06" });
    expect(html).toContain('for="attendee-search"');
    expect(html).toContain(`/organize/matchmaking/preview?event=${EVENT}&amp;attendee=${ATTENDEE}`);
    expect(html).toContain("preview recommendations");
  });

  it("treats a bad attendee id as 'nobody chosen': no preview query, the list is shown", async () => {
    searchAttendees.mockResolvedValue([]);
    const html = await render(PreviewPage as never, { event: EVENT, attendee: "x'; drop table networking.attendees; --" });
    expect(loadPreview).not.toHaveBeenCalled();
    expect(html).toContain("No attendees found");
    expect(html).not.toContain("drop table");
  });

  it("shows a fixed message when the preview cannot be loaded (not a joined attendee, or an error), without its text", async () => {
    loadPreview.mockRejectedValue(new Error("secret relation"));
    const html = await render(PreviewPage as never, { event: EVENT, attendee: ATTENDEE });
    expect(html).toContain("Could not load this preview");
    expect(html).not.toContain("secret relation");
  });

  it("shows no search term back unescaped", async () => {
    searchAttendees.mockResolvedValue([]);
    const html = await render(PreviewPage as never, { event: EVENT, q: '"><script>alert(1)</script>' });
    expect(html).not.toContain("<script>alert(1)");
  });
});
