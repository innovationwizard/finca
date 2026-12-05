import { describe, expect, it } from "vitest";
import { fieldsFromLayout, fieldsFromQueries, lowConfidenceFields, parseDpiDate, readIdentityLines, stripCui } from "./read-document";

const DPI = [
  "REPUBLICA DE GUATEMALA",
  "DOCUMENTO PERSONAL DE IDENTIFICACION",
  "APELLIDOS",
  "Pérez García",
  "NOMBRES",
  "Juan Carlos",
  "CUI",
  "1234 56789 0101",
  "FECHA DE NACIMIENTO",
  "01 ENE 1990",
];

const PARTIDA = [
  "CERTIFICADO DE NACIMIENTO",
  "APELLIDOS DEL INSCRITO",
  "López Méndez",
  "NOMBRES DEL INSCRITO",
  "María Elena",
  "CUI: 2458 11223 0101",
];

describe("readIdentityLines", () => {
  it("reads a DPI front and the printed birth date", () => {
    expect(readIdentityLines(DPI, "DPI")).toEqual({
      nombres: "Juan Carlos",
      apellidos: "Pérez García",
      cui: "1234567890101",
      birthDate: "1990-01-01",
    });
  });

  it("reads a printed partida with the value on the CUI line", () => {
    expect(readIdentityLines(PARTIDA, "PARTIDA")).toEqual({
      nombres: "María Elena",
      apellidos: "López Méndez",
      cui: "2458112230101",
      birthDate: null,
    });
  });

  it("leaves a CUI empty when the labeled number is not 13 digits", () => {
    const lines = ["NOMBRES", "Ana", "APELLIDOS", "Ruiz", "CUI", "1234 5678"];
    expect(readIdentityLines(lines, "DPI").cui).toBeNull();
    expect(readIdentityLines(lines, "DPI").nombres).toBe("Ana");
  });

  it("does not guess a CUI when several 13-digit numbers are on the page", () => {
    const lines = [
      "NOMBRES",
      "Ana",
      "APELLIDOS",
      "Ruiz",
      "Nota 1111222233334",
      "Otro 5555666677778",
    ];
    expect(readIdentityLines(lines, "PARTIDA").cui).toBeNull();
  });

  it("turns 09AGO1994 into an ISO date and strips CUI spaces", () => {
    expect(parseDpiDate("09AGO1994")).toBe("1994-08-09");
    expect(parseDpiDate("09 AGO 1994")).toBe("1994-08-09");
    expect(stripCui("2538 15657 0613")).toBe("2538156570613");
  });

  it("keeps a partial read and flags a low-confidence field", () => {
    const parsed = fieldsFromQueries([
      { alias: "NOMBRE", text: "CEIDY ARCELÍ", confidence: 96 },
      { alias: "APELLIDO", text: "HERNÁNDEZ SOLANO", confidence: 94 },
      { alias: "CUI", text: "2538 15657 0613", confidence: 70 },
      { alias: "FECHA_NACIMIENTO", text: "09AGO1994", confidence: 91 },
    ]);
    expect(parsed.fields).toEqual({
      nombres: "CEIDY ARCELÍ",
      apellidos: "HERNÁNDEZ SOLANO",
      cui: "2538156570613",
      birthDate: "1994-08-09",
    });
    expect(lowConfidenceFields(parsed.confidence, parsed.fields)).toEqual(["cui"]);
  });

  it("reads the lines under each Spanish DPI label and ignores the issue date", () => {
    const parsed = fieldsFromLayout([
      { text: "NOMBRE:", confidence: 100, top: 0.231, left: 0.357 },
      { text: "2538 15657 0613", confidence: 100, top: 0.259, left: 0.043 },
      { text: "CEIDY", confidence: 100, top: 0.267, left: 0.357 },
      { text: "ARCELÍ", confidence: 94, top: 0.299, left: 0.356 },
      { text: "CUI", confidence: 97, top: 0.235, left: 0.161 },
      { text: "APELLIDO:", confidence: 100, top: 0.37, left: 0.356 },
      { text: "HERNÁNDEZ", confidence: 100, top: 0.396, left: 0.359 },
      { text: "SOLANO", confidence: 100, top: 0.442, left: 0.358 },
      { text: "FECHA DE NACIMIENTO:", confidence: 100, top: 0.697, left: 0.357 },
      { text: "09AGO1994", confidence: 99, top: 0.732, left: 0.356 },
      { text: "reidy arceli Hernandez Solano", confidence: 72, top: 0.835, left: 0.299 },
      { text: "13SEP2023", confidence: 100, top: 0.926, left: 0.793 },
    ]);
    expect(parsed.fields).toEqual({
      nombres: "CEIDY ARCELÍ",
      apellidos: "HERNÁNDEZ SOLANO",
      cui: "2538156570613",
      birthDate: "1994-08-09",
    });
    expect(parsed.confidence.nombres).toBe(94);
    expect(lowConfidenceFields(parsed.confidence, parsed.fields)).toEqual([]);
  });
});
