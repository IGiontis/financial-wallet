import { beforeAll, describe, expect, it } from "vitest";
import i18n from "../../i18n";
import { fuelFacts } from "./fuelFacts";

beforeAll(async () => {
  await i18n.changeLanguage("el");
});
const facts = (fuel: Parameters<typeof fuelFacts>[0], name = "BP") => fuelFacts(fuel, name, i18n.t, "EUR", "el-GR").map((f) => `${f.label}: ${f.value.replace(/\u00a0/g, " ")}`);

describe("fuelFacts", () => {
  it("a box for each thing filled in, in the reader's numbers", () => {
    expect(facts({ fuelType: "petrol", quantity: 28.67, pricePerUnit: 1.742, odometer: 84210, place: "Λαμία" })).toEqual(["Τύπος καυσίμου: Βενζίνη", "Ποσότητα: 28,67 L", "Τιμή / L: 1,742 €", "Χιλιόμετρα: 84.210 km", "Τόπος: Λαμία"]);
  });

  it("only what was filled in: a form's empty fields are none, a 0 on the odometer is one", () => {
    expect(facts({ fuelType: "electric", quantity: "", pricePerUnit: "", odometer: 0, place: "" })).toEqual(["Τύπος καυσίμου: Ηλεκτρικό", "Χιλιόμετρα: 0 km"]);
    expect(facts({ fuelType: "" })).toEqual([]);
    expect(facts(undefined)).toEqual([]);
  });

  it("does not say the place again when it is the record's name", () => {
    expect(facts({ fuelType: "petrol", place: "bp " })).toEqual(["Τύπος καυσίμου: Βενζίνη"]);
  });
});
