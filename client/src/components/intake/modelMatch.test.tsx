import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { DevicePicker } from "./DevicePicker";
import { EMPTY_DEVICE, type NewDevice } from "./intake";
import { ModelMatch } from "./modelMatch";

const BRANDS = [
  { id: "b1", name: "Apple" },
  { id: "b2", name: "Samsung" },
];
const MODELS = [
  {
    id: "m1",
    name: "iPhone 13",
    brandId: "b1",
    deviceType: "movil" as const,
    active: true,
  },
  {
    id: "m2",
    name: "iPad 9",
    brandId: "b1",
    deviceType: "tablet" as const,
    active: true,
  },
  {
    id: "m3",
    name: "iPhone 8",
    brandId: "b1",
    deviceType: "movil" as const,
    active: false,
  },
  {
    id: "m4",
    name: "Galaxy S23",
    brandId: "b2",
    deviceType: null,
    active: true,
  },
];
const match = new ModelMatch(BRANDS, MODELS);

describe("ModelMatch", () => {
  it("suggests the brand's models still in use", () => {
    expect(match.brandNames()).toEqual(["Apple", "Samsung"]);
    expect(match.modelNames("apple")).toEqual(["iPad 9", "iPhone 13"]);
    expect(match.modelNames("Nokia")).toEqual([]);
  });

  it("lists a brand the catalogue repeats only once", () => {
    const twice = new ModelMatch([...BRANDS, { ...BRANDS[0], id: "b9" }], MODELS);
    expect(twice.brandNames()).toEqual(["Apple", "Samsung"]);
  });

  it("offers the catalogue's spelling of a look-alike, and nothing for an exact name", () => {
    expect(match.brandLookalike("APPLE ")).toBe("Apple");
    expect(match.brandLookalike("Apple")).toBeNull();
    expect(match.modelLookalike("apple", "iphone  13")).toBe("iPhone 13");
    expect(match.modelLookalike("Apple", "iPhone 13")).toBeNull();
    expect(match.modelLookalike("Apple", "iPhone 14")).toBeNull();
  });

  it("reads brand and model from one field", () => {
    expect(match.split("")).toEqual({ brand: "", model: "" });
    expect(match.split(" iPhone  13 ")).toEqual({ brand: "Apple", model: "iPhone 13" });
    expect(match.split("apple iphone 13")).toEqual({ brand: "Apple", model: "iphone 13" });
    expect(match.split("Samsung Galaxy S99")).toEqual({ brand: "Samsung", model: "Galaxy S99" });
    // A line the catalogue does not have yet still tells the brand.
    expect(match.split("iphone 17 pro")).toEqual({ brand: "Apple", model: "iphone 17 pro" });
    expect(match.split("Redmi Note 13")).toEqual({ brand: "Xiaomi", model: "Redmi Note 13" });
    expect(match.split("pixel 8")).toEqual({ brand: "Google", model: "pixel 8" });
    expect(match.split("3310")).toEqual({ brand: "", model: "3310" });
  });

  it("suggests full names holding every word, the closest first", () => {
    expect(match.suggest("13")).toEqual(["Apple iPhone 13"]);
    expect(match.suggest("apple ip")).toEqual(["Apple iPad 9", "Apple iPhone 13"]);
    // A model no longer in use is not offered.
    expect(match.suggest("iphone 8")).toEqual([]);
    expect(match.suggest("  ")).toEqual([]);
  });

  it("offers the catalogue's name for a look-alike or a slip", () => {
    expect(match.correction("iphone 13")).toBe("Apple iPhone 13");
    expect(match.correction("iPhone 13")).toBeNull();
    expect(match.correction("Apple iPhone 13")).toBeNull();
    expect(match.correction("galaxy s2e")).toBe("Samsung Galaxy S23");
    expect(match.correction("iphone 12")).toBe("Apple iPhone 13");
    expect(match.correction("nokia 3310")).toBeNull();
    expect(match.correction("ipd")).toBeNull();
  });

  it("knows a model written short, with or without the brand (Daniel, 2026-12-05)", () => {
    const wide = new ModelMatch(
      [...BRANDS, { id: "b3", name: "Xiaomi" }, { id: "b4", name: "Motorola" }, { id: "b5", name: "OPPO" }],
      [
        ...MODELS,
        { id: "m5", name: "Galaxy A54 5G", brandId: "b2", deviceType: "movil" as const, active: true },
        { id: "m6", name: "Redmi Note 13 Pro", brandId: "b3", active: true },
        { id: "m7", name: "moto g54 5G", brandId: "b4", active: true },
        { id: "m8", name: "Galaxy A15", brandId: "b2", active: true },
        { id: "m9", name: "A15", brandId: "b5", active: true },
      ],
    );
    expect(wide.split("a54")).toEqual({ brand: "Samsung", model: "Galaxy A54 5G" });
    expect(wide.split("Samsung A54")).toEqual({ brand: "Samsung", model: "Galaxy A54 5G" });
    expect(wide.split("note 13 pro")).toEqual({ brand: "Xiaomi", model: "Redmi Note 13 Pro" });
    expect(wide.split("xiaomi note 13 pro")).toEqual({ brand: "Xiaomi", model: "Redmi Note 13 Pro" });
    expect(wide.split("g54")).toEqual({ brand: "Motorola", model: "moto g54 5G" });
    expect(wide.typeOf("Samsung", wide.split("a54").model)).toBe("movil");
    // Two brands have an «A15»: the brand is asked for, nothing is guessed.
    expect(wide.split("a15")).toEqual({ brand: "", model: "a15" });
    expect(wide.split("oppo a15")).toEqual({ brand: "OPPO", model: "a15" });
    // Already the catalogue's name: nothing to correct.
    expect(wide.correction("a54")).toBeNull();
    // Suggestions for short names and words in any order.
    expect(wide.suggest("samsung a54")).toEqual(["Samsung Galaxy A54 5G"]);
    expect(wide.suggest("redmi note13")).toEqual(["Xiaomi Redmi Note 13 Pro"]);
    expect(wide.suggest("a15")).toEqual(["OPPO A15", "Samsung Galaxy A15"]);
  });

  it("proposes the model's device type", () => {
    expect(match.typeOf("Apple", "ipad 9")).toBe("tablet");
    expect(match.typeOf("Samsung", "Galaxy S23")).toBeNull();
    expect(match.typeOf("Apple", "")).toBeNull();
  });
});

describe("DevicePicker with the catalogue", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200 });
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) =>
      json(
        url.endsWith("/brands")
          ? BRANDS
          : url.endsWith("/models")
            ? MODELS
            : [],
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const mount = async (start: NewDevice) => {
    let device = start;
    const onChange = vi.fn((d) => (device = d));
    const view = render(<DevicePicker clientId={null} value={device} onChange={onChange} />);
    await act(async () => {});
    const type = (label: RegExp, text: string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
      view.rerender(<DevicePicker clientId={null} value={device} onChange={onChange} />);
    };
    return { onChange, type, get: () => device };
  };

  it("reads the brand from the model, with its type and spelling", async () => {
    const { onChange, type, get } = await mount(EMPTY_DEVICE);
    expect(screen.queryByLabelText(/^Marca/)).toBeNull();
    type(/^Modelo/, "ipad 9");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ brand: "Apple", model: "ipad 9", type: "tablet" }),
    );
    screen.getByText(/Marca: Apple/);
    fireEvent.click(screen.getByRole("button", { name: "Usar «Apple iPad 9»" }));
    expect(get()).toMatchObject({ brand: "Apple", model: "iPad 9" });
  });

  it("asks for the brand only when the model does not tell it", async () => {
    const { type, get } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "3310");
    expect(get()).toMatchObject({ brand: "", model: "3310" });
    type(/^Marca/, "Nokia");
    expect(get()).toMatchObject({ brand: "Nokia", model: "3310" });
    // With the brand written by hand, the field keeps only the model.
    type(/^Modelo/, "3310 4G");
    expect(get()).toMatchObject({ brand: "Nokia", model: "3310 4G" });
  });

  it("lists the catalogue's models under the field, and saves the one chosen", async () => {
    const { type, get } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "samsung s23");
    const list = screen.getByRole("listbox", { name: "Sugerencias del catálogo" });
    const option = screen.getByRole("button", { name: "Samsung Galaxy S23" });
    expect(list.contains(option)).toBe(true);
    fireEvent.click(option);
    expect(get()).toMatchObject({ brand: "Samsung", model: "Galaxy S23" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("picks a suggestion with the arrow keys and Enter", async () => {
    const { type, get } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "ip");
    const field = screen.getByLabelText(/^Modelo/);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(get()).toMatchObject({ brand: "Apple", model: "iPhone 13" });
  });

  it("completes the only suggestion with Enter or Tab, without a click", async () => {
    const { type, get } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "samsung s23");
    const field = screen.getByLabelText(/^Modelo/);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(get()).toMatchObject({ brand: "Samsung", model: "Galaxy S23" });
    cleanup();
    const second = await mount(EMPTY_DEVICE);
    second.type(/^Modelo/, "samsung s23");
    fireEvent.keyDown(screen.getByLabelText(/^Modelo/), { key: "Tab" });
    expect(second.get()).toMatchObject({ brand: "Samsung", model: "Galaxy S23" });
  });

  it("does not guess with Enter when several models fit", async () => {
    const { type, onChange } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "ip");
    onChange.mockClear();
    fireEvent.keyDown(screen.getByLabelText(/^Modelo/), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says which catalogue model a short name is saved as", async () => {
    const { type, get } = await mount(EMPTY_DEVICE);
    type(/^Modelo/, "s23");
    expect(get()).toMatchObject({ brand: "Samsung", model: "Galaxy S23" });
    screen.getByText(/Se guarda como «Galaxy S23»/);
  });

  it("shows a device set from outside as one name", async () => {
    await mount({ ...EMPTY_DEVICE, brand: "Apple", model: "iPhone 13" });
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("Apple iPhone 13");
    cleanup();
    await mount({ ...EMPTY_DEVICE, brand: "Nokia", model: "3310" });
    expect((screen.getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("3310");
    expect((screen.getByLabelText(/^Marca/) as HTMLInputElement).value).toBe("Nokia");
  });
});
