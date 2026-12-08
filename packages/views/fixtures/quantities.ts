import type { ClaimQuantity } from "../src/records";

// Claims extracted before extract-16 carry no structured figure. These figures are read from the
// claims' own propositions, as current extraction records them, so the fixtures can chart them.
export const quantityPatches: Record<string, ClaimQuantity> = {
  cl_0mvedd06w9598600b1c: {
    value: 13,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mvedd06wa7b8ef3a64: {
    value: 17,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mveddavce50e58dfec: {
    value: 12,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve9bcm0ed0cf6ee75: {
    value: 5,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve9a06s0e15ec7bc5: {
    value: 2,
    upper: null,
    bound: "exact",
    measure: "officers killed",
  },
  cl_0mve9cg6u28ce33577f: {
    value: 12,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve9am0d97c2a73d02: {
    value: 430,
    upper: null,
    bound: "at_least",
    measure: "Houthi fighters 'neutralised'",
  },
  cl_0mvedmkpr6015fc8b03: {
    value: 5_300_000_000,
    upper: null,
    bound: "exact",
    measure: "US dollars in Saudi deposits",
  },
  cl_0mvedlnw63d3bf4c5c7: {
    value: 11_000_000_000,
    upper: null,
    bound: "about",
    measure: "US dollars in lost Suez revenue",
  },
  cl_0mvedmkxhb808292434: {
    value: 70_000,
    upper: null,
    bound: "about",
    measure: "Egyptian soldiers in Yemen",
  },
  cl_0mve92p1i8f268f76e6: {
    value: 9,
    upper: null,
    bound: "at_least",
    measure: "people killed",
  },
  cl_0mve9b3gy6f02a9d1fd: {
    value: 7,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve9axgu401b73764c: {
    value: 3,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve968y36ac655c90b: {
    value: 1,
    upper: null,
    bound: "exact",
    measure: "people killed",
  },
  cl_0mve9806zf394e36b6c: {
    value: 76,
    upper: null,
    bound: "exact",
    measure: "strikes on the energy sector",
  },
  cl_0mve9b3gy12a4887e51: {
    value: 289,
    upper: null,
    bound: "exact",
    measure: "of 332 drones downed",
  },
  cl_0mve9bldq70506b7af8: {
    value: 1015,
    upper: null,
    bound: "exact",
    measure: "Ukrainian drones downed",
  },
  cl_0mvedff8a19599631ff: {
    value: 2700,
    upper: null,
    bound: "about",
    measure: "drones launched in a week",
  },
  cl_0mve9bldqbb0c961300: {
    value: 20_000,
    upper: null,
    bound: "about",
    measure: "people without electricity",
  },
  cl_0mve90tvfd6ce64b036: {
    value: 4,
    upper: null,
    bound: "exact",
    measure: "service members killed",
  },
};
