import { describe, expect, it } from "vitest";
import { readIdentityLines } from "./read-document";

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
  it("reads a DPI front without taking the birth date", () => {
    expect(readIdentityLines(DPI, "DPI")).toEqual({
      nombres: "Juan Carlos",
      apellidos: "Pérez García",
      cui: "1234567890101",
    });
  });

  it("reads a printed partida with the value on the CUI line", () => {
    expect(readIdentityLines(PARTIDA, "PARTIDA")).toEqual({
      nombres: "María Elena",
      apellidos: "López Méndez",
      cui: "2458112230101",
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
});
