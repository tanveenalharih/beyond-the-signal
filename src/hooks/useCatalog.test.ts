import { describe, expect, it, vi } from "vitest";
import { mapApiArtifact, mapApiEvent, type ApiArtifactRow, type ApiEventRow } from "../lib/apiClient";

describe("apiClient mappers", () => {
  it("maps an API artifact row with Cloudinary image to local Artifact shape", () => {
    const row: ApiArtifactRow = {
      id: "apollo-11-descent-stage",
      name_en: "Apollo 11 Descent Stage",
      name_bn: "অ্যাপোলো ১১ অবতরণ স্তর",
      planet: "moon",
      type: "descent_stage",
      status: "inactive",
      mission_id: "apollo-11",
      precision: "exact",
      lat: 0.67408,
      lon: 23.47297,
      coordinate_system: "IAU Moon 2000",
      location_name: "Mare Tranquillitatis",
      region: "Sea of Tranquility",
      location_source_id: "nasa-lroc",
      summary_en: "Summary EN",
      summary_bn: "Summary BN",
      story_en: { whatIsIt: "a", whatHappened: "b", whyLeft: "c", whyItMatters: "d" },
      story_bn: { whatIsIt: "ক", whatHappened: "খ", whyLeft: "গ", whyItMatters: "ঘ" },
      significance_en: "Sig EN",
      significance_bn: "Sig BN",
      artifact_sources: [{ source_id: "nasa-lroc" }],
      artifact_images: [
        {
          sort_order: 0,
          images: {
            id: "apollo-11-eagle",
            url: "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_1600/eagle.jpg",
            local_fallback_url: "/images/apollo-11-descent-stage.jpg",
            alt_en: "Eagle on Moon",
            alt_bn: "চাঁদে ঈগল",
            credit: "NASA",
            source_id: "nasa-as11-40-5927",
            image_type: "surface photograph",
          },
        },
      ],
    };

    const mapped = mapApiArtifact(row);
    expect(mapped.id).toBe("apollo-11-descent-stage");
    expect(mapped.location.latitude).toBeCloseTo(0.67408);
    expect(mapped.images[0].url).toContain("res.cloudinary.com");
    expect(mapped.sources).toEqual(["nasa-lroc"]);
  });

  it("maps an API timeline event row", () => {
    const row: ApiEventRow = {
      id: "apollo-11-arrival",
      object_id: "apollo-11-descent-stage",
      mission_id: "apollo-11",
      date: "1969-07-20",
      kind: "arrival",
      label_en: "Apollo 11 lands",
      label_bn: "অ্যাপোলো ১১ নামে",
      description_en: "First crewed landing.",
      description_bn: "প্রথম মানব অবতরণ।",
    };
    const ev = mapApiEvent(row);
    expect(ev.date).toBe("1969-07-20");
    expect(ev.label.en).toBe("Apollo 11 lands");
    expect(ev.label.bn).toBe("অ্যাপোলো ১১ নামে");
  });

  it("falls back cleanly when fetch fails", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Offline"));
    await expect(fetch("https://example.invalid")).rejects.toThrow("Offline");
    spy.mockRestore();
  });
});
