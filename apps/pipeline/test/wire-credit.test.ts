import { describe, expect, it } from "vitest";

import {
  isAgencyCopy,
  isPaywalled,
  soleWireCredit,
} from "../src/ingest/capture";
import { sourceTrims } from "../src/ingest/sources";

describe("soleWireCredit", () => {
  it("names a directly read wire credited alone", () => {
    expect(soleWireCredit("Reuters")).toBe("reuters");
    expect(soleWireCredit("By Reuters ")).toBe("reuters");
  });

  it("keeps shared credits, other wires and staff bylines", () => {
    expect(soleWireCredit("Reuters, AFP")).toBeNull();
    expect(soleWireCredit("AFP")).toBeNull();
    expect(soleWireCredit("Fatos Bytyci")).toBeNull();
    expect(soleWireCredit(null)).toBeNull();
  });
});

describe("isAgencyCopy", () => {
  it("matches bylines crediting agencies alone", () => {
    expect(isAgencyCopy("AFP")).toBe(true);
    expect(isAgencyCopy("By AP and Reuters")).toBe(true);
    expect(isAgencyCopy("PTI")).toBe(true);
  });

  it("keeps staff and mixed bylines", () => {
    expect(isAgencyCopy("Stanly Johny")).toBe(false);
    expect(isAgencyCopy("The Hindu Bureau")).toBe(false);
    expect(isAgencyCopy("Meera Srinivasan, AFP")).toBe(false);
    expect(isAgencyCopy(null)).toBe(false);
  });
});

describe("desk trims", () => {
  it("drops TASS's relay and Taipei Times' agency desks", () => {
    expect(sourceTrims.tass?.skipPath?.test("/world/2203759")).toBe(true);
    expect(sourceTrims.tass?.skipPath?.test("/politics/2203535")).toBe(false);
    const taipei = sourceTrims.taipeitimes?.skipPath;
    expect(taipei?.test("/News/biz/archives/2026/10/18/2003866145")).toBe(true);
    expect(taipei?.test("/News/taiwan/archives/2026/10/18/2003866169")).toBe(
      false
    );
  });

  it("drops Politico Europe's podcasts", () => {
    const skip = sourceTrims.politicoeu?.skipPath;
    expect(
      skip?.test("/podcast/berlin-playbook-podcast/security-sunday/")
    ).toBe(true);
    expect(skip?.test("/article/emmanuel-macron-transparency/")).toBe(false);
  });

  it("drops The Wire's PTI copies and Radio Dabanga's op-eds", () => {
    expect(sourceTrims.thewire?.skipPath?.test("/ptiprnews/some-story")).toBe(
      true
    );
    expect(sourceTrims.thewire?.skipPath?.test("/politics/19-dead")).toBe(
      false
    );
    expect(
      sourceTrims.dabanga?.skipTitle?.test("Op-ed: Performing refugeehood")
    ).toBe(true);
  });

  it("drops Medyascope's numbered programme episodes, not its reports", () => {
    const skip = sourceTrims.medyascope?.skipTitle;
    expect(
      skip?.test("Tarık Çelenk ile Sağduyu (122): Kızıl Sultan’dan Ulu Hakan’a")
    ).toBe(true);
    expect(
      skip?.test("Atıf Ünaldı ile Netizen (423) : Yapay zekâ tehdit mi?")
    ).toBe(true);
    expect(
      skip?.test(
        "19 Mart eylemleri nedeniyle gözaltına alınan 5 öğrenciye dava açıldı"
      )
    ).toBe(false);
    expect(skip?.test("Erdoğan ile Putin görüştü")).toBe(false);
  });

  it("drops digests of stories carried in full, and a markets column", () => {
    expect(
      sourceTrims.tass?.skipTitle?.test(
        "IN BRIEF: Kremlin Spokesman’s key statements on Ukraine, China, Armenia"
      )
    ).toBe(true);
    expect(
      sourceTrims.yonhap?.skipTitle?.test(
        "Top headlines in major S. Korean newspapers"
      )
    ).toBe(true);
    expect(
      sourceTrims.reuters?.skipTitle?.test(
        "Morning Bid: Tesla may get rocket boosters for real this time"
      )
    ).toBe(true);
    expect(
      sourceTrims.tass?.skipTitle?.test(
        "Putin to meet Chinese Premier Li Qiang"
      )
    ).toBe(false);
  });

  it("drops Anadolu's morning briefing, which restates its full stories", () => {
    const trim = sourceTrims.anadolu;
    expect(trim?.skipTitle?.test("Morning Briefing: Oct. 21, 2026")).toBe(true);
    expect(
      trim?.skipPath?.test("/en/world/morning-briefing-oct-21-2026/4095279")
    ).toBe(true);
    expect(
      trim?.skipPath?.test(
        "/en/europe/witkoff-arrives-in-st-petersburg/4095301"
      )
    ).toBe(false);
  });

  it("finds the agency's credit in an Africanews body", () => {
    const credit = sourceTrims.africanews?.agencyCredit;
    expect(credit?.test("Pope Leo led prayers.\nBy AP\n6 hours ago")).toBe(
      true
    );
    expect(
      credit?.test(
        "Text.\nCopyright 2026 The Associated Press. All rights reserved"
      )
    ).toBe(true);
    expect(credit?.test("By Moki Kindzeka\nYaoundé, Cameroon")).toBe(false);
  });

  it("keeps the UN's Secretary-General and Security Council pages", () => {
    const skip = sourceTrims.un?.skipPath;
    expect(skip?.test("/en/2026/sgsm23334.doc.htm")).toBe(false);
    expect(skip?.test("/en/2026/sc16481.doc.htm")).toBe(false);
    expect(skip?.test("/en/2026/gadis3771.doc.htm")).toBe(true);
    expect(skip?.test("/en/2026/sc16481")).toBe(true);
  });

  it("reads the Commission's press corner from its API", () => {
    const api = sourceTrims.eucommission?.articleApi;
    expect(
      api?.url(
        new URL(
          "https://ec.europa.eu/commission/presscorner/detail/en/statement_26_2194"
        )
      )
    ).toBe(
      "https://ec.europa.eu/commission/presscorner/api/documents?reference=STATEMENT/26/2194&language=en"
    );
    expect(
      api?.page({ docuLanguageResource: { htmlContent: "<p>We condemn</p>" } })
    ).toContain("<article><p>We condemn</p></article>");
    expect(api?.page({ docuLanguageResource: null })).toBeNull();
  });

  it("drops Yonhap's flashes and digests", () => {
    const skip = sourceTrims.yonhap?.skipTitle;
    expect(
      skip?.test("(URGENT) N. Korea says it conducted new torpedo test")
    ).toBe(true);
    expect(skip?.test("Yonhap News Summary")).toBe(true);
    expect(
      skip?.test("(LEAD) N. Korea tests new precision-guided torpedo")
    ).toBe(false);
  });
});

describe("isPaywalled", () => {
  it("recognizes a Substack post kept to paying subscribers", () => {
    expect(
      isPaywalled(
        "dropsite",
        "The ceasefire held.\nThis post is for paid subscribers"
      )
    ).toBe(true);
  });
});
