import { beforeEach, describe, expect, it, vi } from "vitest";
import { mediathekCache } from "@/lib/cache";
import { MatchingStrategy, type ApiResultItem, type Ruleset, type TvdbData } from "@/types";
import { queryContent } from "./content-search";
import { fetchSearchResultsById } from "./mediathek";
import { getAllTopics, getRulesetsForTopicAndTvdbId } from "./rulesets";
import { getShowInfoByTvdbId } from "./shows";

// The fixture URLs do not exist; keep the reachability probe off the network.
vi.mock("@/lib/reachability", () => ({ dropGoneItems: vi.fn(async (items: unknown[]) => items) }));
vi.mock("@/lib/settings", () => ({
  getSetting: vi.fn(async () => null),
  getMinDurationSeconds: vi.fn(async () => 0),
  isSeriesUmlautStrippingEnabled: vi.fn(async () => false),
}));
vi.mock("./content-search", () => ({
  queryContent: vi.fn(),
  isPartialContent: vi.fn(() => false),
}));
vi.mock("./shows", () => ({ getShowInfoByTvdbId: vi.fn() }));
vi.mock("./rulesets", () => ({
  ensureRulesetsLoaded: vi.fn(async () => undefined),
  getAllTopics: vi.fn(() => []),
  getRulesetsForTopic: vi.fn(() => []),
  getRulesetsForTopicAndTvdbId: vi.fn(() => []),
  getOrGenerateRulesetForShow: vi.fn(async () => null),
}));

const show: TvdbData = {
  id: 457120,
  name: "Single Bells",
  germanName: "Single Bells",
  aliases: [],
  episodes: [
    { name: "Izzy", seasonNumber: 2, episodeNumber: 1, aired: null, runtime: 23 },
    { name: "Sylvain", seasonNumber: 2, episodeNumber: 2, aired: null, runtime: 23 },
  ],
};

const rule: Ruleset = {
  id: 1,
  mediaId: 1,
  topic: "Single Bells",
  priority: 1,
  filters: "[]",
  titleRegexRules: "[]",
  episodeRegex: "(?<=[E/])(\\d{2})(?=\\))",
  seasonRegex: "(?<=[S(])(\\d{2})(?=[/E])",
  matchingStrategy: MatchingStrategy.SeasonAndEpisodeNumber,
  media: {
    media_id: 1,
    media_name: "Single Bells",
    media_type: "tv",
    media_tvdbId: 457120,
    media_tmdbId: null,
    media_imdbId: null,
  },
};

function item(title: string, file: string): ApiResultItem {
  return {
    channel: "ZDFneo",
    topic: "Single Bells",
    title,
    description: "",
    filmlisteTimestamp: 1_700_000_000,
    duration: 1400,
    size: 1_000_000_000,
    url_website: "https://example.com/",
    url_video: `https://example.com/${file}.mp4`,
    url_video_low: "",
    url_video_hd: "",
  };
}

async function search(items: ApiResultItem[]): Promise<string[]> {
  vi.mocked(queryContent).mockResolvedValue(items);
  const xml = await fetchSearchResultsById(show, "2", null, 100, 0);
  return [...xml.matchAll(/<title>(Single\.Bells\.[^<]*)<\/title>/g)].map((match) => match[1]);
}

beforeEach(() => {
  mediathekCache.clear();
  vi.mocked(getShowInfoByTvdbId).mockResolvedValue(show);
  vi.mocked(getAllTopics).mockReturnValue(["Single Bells"]);
  vi.mocked(getRulesetsForTopicAndTvdbId).mockReturnValue([rule]);
});

describe("foreign-language versions of an episode", () => {
  it("offers only the German one when both exist, in either order", async () => {
    const both = [item("Izzy (S02/E01)(nld)", "a3a4"), item("Izzy (S02/E01)", "a1a2")];
    for (const items of [both, [...both].reverse()]) {
      mediathekCache.clear();
      const titles = await search(items);
      expect(titles).toHaveLength(1);
      expect(titles[0]).toContain("S02E01.Izzy.GERMAN.");
    }
  });

  it("keeps a lone foreign version, labelled as such", async () => {
    const titles = await search([
      item("Izzy (S02/E01)", "1"),
      item("Sylvain (S02/E02)(nld)", "2"),
      item("Sylvain (S02/E02) (Audiodeskription)", "3"),
    ]);
    expect(titles.filter((title) => title.includes("S02E02.Sylvain.ORIGINAL."))).toHaveLength(1);
  });
});
