import { describe, expect, it } from "vitest";
import {
  createNote,
  shortName,
  startLine,
  splitName,
  EMPTY_CLIENT,
  stepOf,
  EMPTY_DEVICE,
  EMPTY_DRAFT,
  draftReady,
  fromQuote,
  intakePayload,
  missing,
  newClientFrom,
  newLine,
  orderTotal,
  suggestedServices,
  type IntakeState,
  sinCodigo,
  EMPTY_APPOINTMENT,
  appointmentIso,
} from "./intake";
import { appointmentFields, appointmentLabel } from "@/components/orders/orderDetail";
import { dashDots } from "./DevicePicker";
import { withClient } from "./IntakeForm";

const BASE: IntakeState = {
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
const LUCIA = { id: "c1", firstName: "Lucía", lastName: "Fernández", phoneNumber: "612345678" };
const IPHONE = { id: "d1", type: "movil", brand: "Apple", model: "iPhone 13", imei: null, createdAt: "2026-10-01T10:00:00Z" };

describe("newClientFrom", () => {
  it("sends digits to the phone and the rest to the name", () => {
    expect(newClientFrom("lucía 612 345 678")).toMatchObject({ name: "Lucía", phoneNumber: "612 345 678" });
  });
  it("sends an @ to the email", () => {
    expect(newClientFrom(" lucia@correo.es ")).toMatchObject({ email: "lucia@correo.es", name: "" });
  });
});

describe("missing", () => {
  it("lists everything on an empty intake", () => {
    expect(missing(BASE).map((m) => m.text)).toEqual(["Cliente", "Equipo", "Avería (elige un síntoma)"]);
  });
  it("checks the new client's name, phone and the new device's brand and model", () => {
    const s = { ...BASE, client: newClientFrom("61234"), device: EMPTY_DEVICE, faults: ["battery"] };
    expect(missing(s).map((m) => m.field)).toEqual(["client-name", "client-phone", "device-model"]);
    // The brand is asked once a model is written and it does not tell it.
    const nokia = { ...s, device: { ...EMPTY_DEVICE, model: "3310" } };
    expect(missing(nokia).map((m) => m.field)).toEqual(["client-name", "client-phone", "device-brand"]);
  });
  it("is empty with a known client, device and a fault", () => {
    expect(missing({ ...BASE, client: LUCIA, device: IPHONE, faults: ["battery"] })).toEqual([]);
  });
});

describe("withClient", () => {
  it("opens the device form for a new client and keeps it while typing", () => {
    const s = withClient(BASE, newClientFrom("Ana"));
    expect(s.device).toEqual(EMPTY_DEVICE);
    const typed = { ...s, device: { ...EMPTY_DEVICE, brand: "Samsung" } };
    expect(withClient(typed, newClientFrom("Ana 6")).device).toMatchObject({ brand: "Samsung" });
  });
  it("drops the device when the client changes", () => {
    expect(withClient({ ...BASE, client: LUCIA, device: IPHONE }, { ...LUCIA, id: "c2" }).device).toBeNull();
    expect(withClient({ ...BASE, client: LUCIA, device: IPHONE }, null).device).toBeNull();
  });
});

describe("agreed total", () => {
  it("follows the sum unless it was changed, and sends it only when it differs", () => {
    const lines = [newLine("Pantalla", 129), newLine("Cristal", 20)];
    const s = { ...BASE, client: LUCIA, device: IPHONE, faults: ["battery"], lines };
    expect(orderTotal(s)).toBe(149);
    expect("totalPrice" in intakePayload(s).order).toBe(false);
    expect(intakePayload({ ...s, agreedTotal: 149 }).order).not.toHaveProperty("totalPrice");
    expect(intakePayload({ ...s, agreedTotal: 140 }).order).toMatchObject({ totalPrice: 140 });
    expect(orderTotal({ ...s, agreedTotal: 140 })).toBe(140);
    // Without services, the total alone.
    expect(intakePayload({ ...s, lines: [], agreedTotal: 50 }).order).toMatchObject({ totalPrice: 50 });
  });
});

describe("intakePayload", () => {
  it("references a known client and device", () => {
    const p = intakePayload({ ...BASE, client: LUCIA, device: IPHONE, faults: ["other", "battery"], faultNotes: " " });
    expect(p).toEqual({
      clientId: "c1",
      deviceId: "d1",
      order: {
        status: "en_progreso",
        priority: "medium",
        reportedFaults: ["battery", "other"],
        faultNotes: null,
        physicalCondition: null,
        accessories: null,
      },
    });
  });
  it("splits «Nombre y apellidos» and sends the document and billing address", () => {
    expect(splitName("  María  del Carmen Gutiérrez ")).toEqual({ firstName: "María", lastName: "del Carmen Gutiérrez" });
    const p = intakePayload({
      ...BASE,
      client: {
        ...EMPTY_CLIENT,
        name: "Lucía Fernández Ortega",
        dni: " 12345678z ",
        address: "Calle Mayor 3",
        postalCode: "09500",
        city: "Medina de Pomar",
      },
      device: { type: "movil", brand: "Apple", model: "iPhone 13", imei: "", unlock: "none", code: "", pattern: "" },
      faults: ["battery"],
    });
    expect("client" in p && p.client).toEqual({
      firstName: "Lucía",
      lastName: "Fernández Ortega",
      phoneNumber: null,
      email: null,
      dniType: "NIF",
      dni: "12345678z",
      address: "Calle Mayor 3",
      postalCode: "09500",
      city: "Medina de Pomar",
    });
  });

  it("lets a new client go without phone, but not with half a phone or a wrong NIF", () => {
    const at = (client: Partial<typeof EMPTY_CLIENT>) =>
      missing({ ...BASE, client: { ...EMPTY_CLIENT, name: "Ana", ...client } })
        .map((m) => m.field)
        .filter((f) => f.startsWith("client"));
    expect(at({})).toEqual([]);
    expect(at({ phoneNumber: "612 34" })).toEqual(["client-phone"]);
    expect(at({ dni: "12345678A" })).toEqual(["client-dni"]);
    expect(at({ dniType: "PASSPORT", dni: "AB123" })).toEqual([]);
    expect(at({ name: " " })).toEqual(["client-name"]);
  });

  it("sends a new client and device, cleaning the IMEI and leaving out an unused secret", () => {
    const p = intakePayload({
      ...BASE,
      client: { ...EMPTY_CLIENT, name: " Ana ", phoneNumber: "612345678" },
      device: { type: "tablet", brand: "Apple", model: "iPad", imei: "35 6789-10", unlock: "none", code: "1234", pattern: "" },
      faults: ["battery"],
      accessories: "Funda",
      observations: "Urge",
    });
    expect(p).toMatchObject({ client: { firstName: "Ana", lastName: null, phoneNumber: "612345678", email: null } });
    expect("client" in p && p.client).not.toHaveProperty("dni");
    expect("device" in p && p.device).toEqual({ type: "tablet", brand: "Apple", model: "iPad", imei: "35678910" });
    expect(p.order).toMatchObject({ accessories: "Funda", observations: "Urge" });
  });
});

describe("avería declarada", () => {
  const READY = { ...BASE, client: LUCIA, device: IPHONE };
  it("is enough with a symptom or with the client's words", () => {
    expect(missing(READY).map((m) => m.field)).toEqual(["faults"]);
    expect(missing({ ...READY, faults: ["battery"] })).toEqual([]);
    expect(missing({ ...READY, faultNotes: "Se calienta al cargar" })).toEqual([]);
    expect(missing({ ...READY, faultNotes: "   " }).map((m) => m.field)).toEqual(["faults"]);
  });
  it("points each symptom to its usual job, once", () => {
    expect(suggestedServices(["broken_screen", "charging", "audio"])).toEqual([
      "Cambio de pantalla",
      "Cambio de conector de carga",
    ]);
    expect(suggestedServices(["not_turning_on", "liquid_damage"])).toEqual(["Revisión"]);
  });
});

describe("money", () => {
  const PANTALLA = newLine("Cambio de pantalla", 149);
  const FUNDA = newLine("Funda", 9.9);
  const READY = { ...BASE, client: LUCIA, device: IPHONE, faults: ["broken_screen"] };

  it("adds up the lines", () => {
    expect(orderTotal({ lines: [PANTALLA, FUNDA] })).toBe(158.9);
    expect(orderTotal({ lines: [PANTALLA, newLine("Revisión", 0)] })).toBe(149);
  });
  it("refuses a deposit above the total and one without a payment method", () => {
    expect(missing({ ...READY, lines: [PANTALLA], deposit: 200, method: "cash" }).map((m) => m.field)).toEqual(["deposit"]);
    expect(missing({ ...READY, lines: [PANTALLA], deposit: 50, method: null }).map((m) => m.field)).toEqual(["method"]);
  });
  it("adds a service once it says what is done; no amount is 0 €", () => {
    expect(draftReady({ description: "Revisión", price: 0 })).toBe(true);
    expect(draftReady({ description: "Revisión", price: null })).toBe(true);
    expect(draftReady({ description: "  ", price: 20 })).toBe(false);
    expect(newLine("  Cambio de batería ", 50)).toMatchObject({ description: "Cambio de batería", price: 50 });
  });
  it("does not let a service written but not added go unnoticed", () => {
    expect(missing({ ...READY, draft: { description: "Cambio de batería", price: null } }).map((m) => m.text)).toEqual([
      "Pulsa «Añadir» para incluir «Cambio de batería»",
    ]);
    expect(missing({ ...READY, draft: { description: "", price: 30 } }).map((m) => m.field)).toEqual(["service-entry"]);
    expect(missing({ ...READY, draft: { description: "  ", price: null } })).toEqual([]);
  });
  it("sends the rate a line came from, so the server can warn about a missing part", () => {
    const p = intakePayload({ ...READY, lines: [newLine("Pantalla iPhone 13", 99, "11111111-1111-4111-8111-111111111111"), newLine("Funda", 10)] }).order;
    expect(p.lines).toEqual([
      { description: "Pantalla iPhone 13", unitPrice: 99, serviceId: "11111111-1111-4111-8111-111111111111" },
      { description: "Funda", unitPrice: 10 },
    ]);
  });
  it("sends the lines and the deposit only when there are any", () => {
    expect(intakePayload(READY).order).not.toHaveProperty("lines");
    expect(intakePayload(READY).order).not.toHaveProperty("totalPrice");
    expect(intakePayload(READY).order).not.toHaveProperty("waivesQuote");
    expect(intakePayload({ ...READY, waivesQuote: true }).order).toMatchObject({ waivesQuote: true });
    const p = intakePayload({
      ...READY,
      lines: [newLine("Revisión", 0), PANTALLA],
      deposit: 40,
      method: "cash",
    }).order;
    expect(p).toMatchObject({
      lines: [
        { description: "Revisión", unitPrice: 0 },
        { description: "Cambio de pantalla", unitPrice: 149 },
      ],
      amountPaid: 40,
      paymentMethod: "cash",
    });
    expect(p).not.toHaveProperty("totalPrice");
    expect(p).not.toHaveProperty("serviceIds");
  });
});

describe("unlock", () => {
  const NEW = { ...EMPTY_DEVICE, brand: "Samsung", model: "A54" };
  const READY = { ...BASE, client: LUCIA, faults: ["battery"] };

  it("lets the order go without a secret, and stops only a short pattern", () => {
    expect(missing({ ...READY, device: NEW })).toEqual([]);
    expect(missing({ ...READY, device: { ...NEW, unlock: "code" } })).toEqual([]);
    expect(missing({ ...READY, device: { ...NEW, unlock: "pattern" } })).toEqual([]);
    expect(missing({ ...READY, device: { ...NEW, unlock: "pattern", pattern: "1-2-3" } }).map((m) => m.field)).toEqual([
      "device-pattern",
    ]);
    expect(missing({ ...READY, device: { ...NEW, unlock: "pattern", pattern: "1-2-3-6" } })).toEqual([]);
  });
  it("sends the pattern and not a code left from switching", () => {
    const p = intakePayload({ ...READY, device: { ...NEW, unlock: "pattern", code: "1234", pattern: "1-5-9-6" } });
    expect("device" in p && p.device).toMatchObject({ pattern: "1-5-9-6" });
    expect("device" in p && p.device).not.toHaveProperty("code");
  });
  it("saves an empty PIN or pattern as «no tiene» and flags it for the toast", () => {
    for (const device of [
      NEW,
      { ...NEW, unlock: "code" as const, code: "  " },
      { ...NEW, unlock: "pattern" as const },
    ]) {
      const p = intakePayload({ ...READY, device });
      expect("device" in p && p.device).not.toHaveProperty("code");
      expect("device" in p && p.device).not.toHaveProperty("pattern");
      expect(sinCodigo({ ...READY, device })).toBe(true);
    }
    expect(sinCodigo({ ...READY, device: { ...NEW, unlock: "code", code: "1234" } })).toBe(false);
    expect(sinCodigo({ ...READY, device: { ...NEW, unlock: "pattern", pattern: "1-5-9-6" } })).toBe(false);
  });
  it("turns typed dots into the stored format", () => {
    expect(dashDots("1596")).toBe("1-5-9-6");
    expect(dashDots("1 5-0 9")).toBe("1-5-9");
  });
});

describe("fromQuote", () => {
  const QUOTE = {
    id: "q1",
    code: "MP-P0031",
    clientName: "Aitor Etxeberria Uriarte",
    clientPhone: "688 450 117",
    brand: "Apple",
    model: "MacBook Air M1",
    fault: "Daño por líquido",
    total: "795.00",
    lines: [
      { serviceId: "s1", description: "Placa base", unitPrice: "380.00" },
      { serviceId: null, description: "Limpieza", unitPrice: "35.00" },
      { serviceId: "s1", description: "Placa base", unitPrice: "380.00" },
    ],
  };
  const EMPTY = {
    client: null,
    device: null,
    faults: [],
    faultNotes: "",
    physicalCondition: "",
    accessories: "",
    priority: "medium" as const,
    observations: "",
    lines: [],
    draft: EMPTY_DRAFT,
    deposit: null,
    method: null,
    waivesQuote: false,
  };

  it("fills client, device and the quote's lines as written, and sends the quote id", () => {
    const s = fromQuote(EMPTY, QUOTE, null);
    expect(s.client).toEqual({ ...EMPTY_CLIENT, name: "Aitor Etxeberria Uriarte", phoneNumber: "688 450 117" });
    expect(s.device).toMatchObject({ brand: "Apple", model: "MacBook Air M1", unlock: "none" });
    expect(s.lines.map((l) => [l.description, l.price])).toEqual([
      ["Placa base", 380],
      ["Limpieza", 35],
      ["Placa base", 380],
    ]);
    expect(orderTotal(s)).toBe(795);
    expect(s.faultNotes).toBe("Daño por líquido");
    const done = { ...s, faults: ["liquid_damage"] };
    expect(intakePayload(done)).toMatchObject({
      quoteId: "q1",
      order: { lines: [{ description: "Placa base", unitPrice: 380 }, { description: "Limpieza", unitPrice: 35 }, {}] },
    });
  });

  it("reuses the client found with the same phone", () => {
    const known = { id: "c1", firstName: "Aitor", lastName: "Etxeberria", phoneNumber: "688450117" };
    expect(fromQuote(EMPTY, QUOTE, known).client).toBe(known);
  });
});

describe("mobile steps", () => {
  it("knows the step of each missing field", () => {
    expect(["client-search", "client-phone", "device", "device-model", "faults", "service-entry", "method"].map(stepOf)).toEqual([
      0, 0, 1, 1, 2, 3, 3,
    ]);
  });

  it("shortens the client for its chip", () => {
    expect(shortName({ firstName: "Lucía", lastName: "fernández" })).toBe("Lucía F.");
    expect(shortName({ firstName: "Lucía", lastName: null })).toBe("Lucía");
    expect(shortName({ firstName: " ", lastName: "", phoneNumber: "612345678" })).toBe("612345678");
    expect(shortName({ ...EMPTY_CLIENT, name: "María del Carmen" })).toBe("María D.");
  });
});

describe("estado al crear y cita (Daniel, 2026-12-06)", () => {
  const ready: IntakeState = { ...BASE, client: LUCIA, device: IPHONE, faults: ["battery"] };

  it("starts «En progreso» unless another open status is chosen", () => {
    expect(intakePayload(ready).order.status).toBe("en_progreso");
    expect(intakePayload({ ...ready, start: "pendiente_piezas" }).order.status).toBe("pendiente_piezas");
  });

  it("sends the appointment only with «Pendiente cliente», read in local time", () => {
    const appointment = { date: "2026-12-12", time: "10:30", note: "  Trae el cargador " };
    const p = intakePayload({ ...ready, start: "pendiente_cliente", appointment }).order;
    expect(p).toMatchObject({ status: "pendiente_cliente", appointmentNote: "Trae el cargador" });
    expect(p.appointmentAt).toBe(new Date(2026, 11, 12, 10, 30).toISOString());
    expect(appointmentLabel(p.appointmentAt!)).toBe("Sáb 12/12 · 10:30");
    // Changed its mind: back to «En progreso», the appointment is not sent.
    const back = intakePayload({ ...ready, start: "en_progreso", appointment }).order;
    expect(back).not.toHaveProperty("appointmentAt");
    expect(back).not.toHaveProperty("appointmentNote");
  });

  it("takes a day without an hour as «todo el día», and asks for the day if only the hour is written", () => {
    const iso = appointmentIso({ date: "2026-12-12", time: "" })!;
    expect(appointmentLabel(iso)).toBe("Sáb 12/12 · todo el día");
    expect(appointmentFields(iso, null)).toEqual({ date: "2026-12-12", time: "", note: "" });
    expect(missing({ ...ready, start: "pendiente_cliente", appointment: { ...EMPTY_APPOINTMENT } })).toEqual([]);
    const half = { ...ready, start: "pendiente_cliente" as const, appointment: { date: "", time: "10:00", note: "" } };
    expect(missing(half).map((m) => m.field)).toEqual(["appointment-date"]);
    expect(stepOf("appointment-date")).toBe(2);
  });
});

describe("start line and create note (design R5 B·5.5)", () => {
  it("says where the order starts, with the appointment when there is one", () => {
    expect(startLine({})).toBe("En progreso");
    expect(startLine({ start: "pendiente_cliente", appointment: { date: "2099-12-12", time: "", note: "" } })).toBe(
      "Pendiente cliente · cita Sáb 12/12 · todo el día",
    );
    // An appointment typed before switching to another status is not sent.
    expect(startLine({ start: "en_progreso", appointment: { date: "2099-12-12", time: "10:30", note: "" } })).toBe(
      "En progreso",
    );
  });

  it("tells what comes after creating it", () => {
    expect(createNote({}, true)).toBe("Ctrl + Intro · entra en «En progreso» · después se abre el resguardo");
    expect(createNote({ start: "pendiente_piezas" }, true)).toBe(
      "Ctrl + Intro · entra en «Pendiente piezas» · la orden abre con «Pedir pieza…» · después se abre el resguardo",
    );
    expect(createNote({ start: "pendiente_piezas" }, false)).not.toMatch(/Pedir pieza/);
  });
});
