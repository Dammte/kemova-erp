"use client";

import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { CircleEllipsis, Grid3x3, Hash, Laptop, LockOpen, Plus, Smartphone, Tablet } from "lucide-react";
import { SegmentedControl, SelectCards, SelectTiles, TextField, type ChoiceOption } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { DEVICE_TYPE_LABEL } from "@/components/orders/orderDetail";
import PatternLock from "@/components/ui/PatternLock";
import { DEVICE_TYPES, EMPTY_DEVICE, UNLOCKS, cleanImei, isKnown, type KnownDevice, type NewDevice } from "./intake";
import { ModelMatch, type KnownBrand, type KnownModel } from "./modelMatch";
import { sameName } from "@/components/catalog/catalog";
import styles from "./Intake.module.css";

/** Previous devices shown as one-tap cards; the newest first. */
const SHOWN = 4;

/** The card that opens the form for a device not seen before. */
const OTHER = "__other";

const TYPE_ICON: Record<string, (size: number) => ReactNode> = {
  movil: (size) => <Smartphone size={size} aria-hidden />,
  tablet: (size) => <Tablet size={size} aria-hidden />,
  computador: (size) => <Laptop size={size} aria-hidden />,
  otro: (size) => <CircleEllipsis size={size} aria-hidden />,
};
export const typeIcon = (type: string, size: number) => (TYPE_ICON[type] ?? TYPE_ICON.otro)(size);

const TYPE_OPTIONS = DEVICE_TYPES.map(([value, label]) => ({ value, label, icon: typeIcon(value, 24) }));
const UNLOCK_ICON = { none: LockOpen, code: Hash, pattern: Grid3x3 };
const UNLOCK_OPTIONS = UNLOCKS.map(([value, label]) => {
  const Icon = UNLOCK_ICON[value];
  return { value, label, icon: <Icon size={16} aria-hidden /> };
});

/** "159" or "1 5 9" typed by hand become the stored "1-5-9". */
export const dashDots = (s: string) => s.replace(/[^1-9]/g, "").split("").slice(0, 9).join("-");

/** Models offered under the field while typing. */
const SUGGESTED = 8;

const shortDate = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Block 2 of the intake. A returning client's devices come first: one tap
 * fills the device and moves on to the fault (design 1.3, interaction 2).
 */
export function DevicePicker({
  clientId,
  value,
  onChange,
}: {
  /** The chosen client, when it already exists. */
  clientId: string | null;
  value: KnownDevice | NewDevice | null;
  onChange: (device: KnownDevice | NewDevice | null) => void;
}) {
  const [devices, setDevices] = useState<KnownDevice[]>([]);
  const [catalog, setCatalog] = useState<{ brands: KnownBrand[]; models: KnownModel[]; loaded?: true }>({
    brands: [],
    models: [],
  });
  const listId = useId();

  // The catalogue's brands and models, to suggest names and the device type.
  useEffect(() => {
    let live = true;
    const read = <T,>(url: string) =>
      apiFetch(url)
        .then(async (res) => (res.ok ? ((await res.json()) as T[]) : []))
        .catch(() => [] as T[]);
    Promise.all([read<KnownBrand>(`${API_URL}/brands`), read<KnownModel>(`${API_URL}/models`)]).then(([brands, models]) => {
      if (live) setCatalog({ brands, models, loaded: true });
    });
    return () => {
      live = false;
    };
  }, []);
  const match = useMemo(() => new ModelMatch(catalog.brands, catalog.models), [catalog]);

  useEffect(() => {
    setDevices([]);
    if (!clientId) return;
    const controller = new AbortController();
    apiFetch(`${API_URL}/devices/client/${clientId}`, { signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as KnownDevice[]) : []))
      .catch(() => [])
      .then((list) => {
        if (controller.signal.aborted) return;
        const recent = [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        setDevices(recent);
        // A new client, or one without devices, goes straight to the form,
        // unless a device is already filled in (from a quote).
        if (recent.length === 0 && !value) onChange(EMPTY_DEVICE);
      });
    return () => controller.abort();
    // onChange changes on every render of the form; only the client matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const cardOptions: ChoiceOption<string>[] = [
    ...devices.slice(0, SHOWN).map((d) => ({
      value: d.id,
      label: `${d.brand} ${d.model}`,
      icon: typeIcon(d.type, 20),
      sub: (
        <>
          {d.imei && <span className={styles.imei}>···{d.imei.slice(-6)}</span>}
          <span>Registrado el {shortDate.format(new Date(d.createdAt))}</span>
        </>
      ),
    })),
    { value: OTHER, label: "Otro dispositivo", icon: <Plus size={20} aria-hidden />, sub: "Tipo, marca y modelo" },
  ];
  const chips = devices.length > 0 && (
    <SelectCards
      label="Equipos del cliente"
      name="known-device"
      options={cardOptions}
      value={value === null ? null : isKnown<KnownDevice>(value) ? value.id : OTHER}
      onChange={(id) => onChange(id === OTHER ? EMPTY_DEVICE : (devices.find((d) => d.id === id) ?? null))}
      // Interaction 2: after a click on a known device, the fault comes next.
      onPick={(id) => id !== OTHER && document.querySelector<HTMLElement>('[data-field="faults"] input')?.focus()}
    />
  );

  // The «Modelo» field as written; brand and model are read from it.
  const fresh = value && !isKnown<KnownDevice>(value) ? value : null;
  const [name, setName] = useState(() => (fresh ? `${fresh.brand} ${fresh.model}`.trim() : ""));
  // The brand written by hand: the field then holds only the model.
  const [ownBrand, setOwnBrand] = useState(false);
  // The suggestions under «Modelo», and the one the arrow keys are on.
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // A device set from outside (a quote, «Otro dispositivo») rewrites the field.
  useEffect(() => {
    // The brand is read with the catalogue, so this waits for it.
    if (!fresh || !catalog.loaded) return;
    const read = ownBrand ? { brand: fresh.brand, model: name.trim() } : match.split(name);
    if (read.brand === fresh.brand && read.model === fresh.model) return;
    const joined = `${fresh.brand} ${fresh.model}`.trim();
    const again = match.split(joined);
    // A brand the model does not tell («Nokia 3310» with no Nokia yet) stays apart.
    const apart = !!fresh.brand && (again.brand !== fresh.brand || again.model !== fresh.model);
    setOwnBrand(apart);
    setName(apart ? fresh.model : joined);
    // Only a change of the device itself matters, not each keystroke's name.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh?.brand, fresh?.model, catalog.loaded]);

  if (!value || isKnown<KnownDevice>(value)) {
    return (
      <>
        {chips}
        {value && (
          <p className={styles.muted}>
            {[DEVICE_TYPE_LABEL[value.type] ?? value.type, `${value.brand} ${value.model}`, value.imei && `IMEI ${value.imei}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {!clientId && !value && <p className={styles.muted}>Elige primero el cliente.</p>}
      </>
    );
  }

  const set = (patch: Partial<NewDevice>) => {
    const next = { ...value, ...patch };
    // Design R2 3.8: a known model proposes its device type.
    if ("brand" in patch || "model" in patch) {
      const type = match.typeOf(next.brand, next.model);
      if (type) next.type = type;
    }
    onChange(next);
  };
  // One «Modelo» field; the brand is read from it (Daniel, 2026-12-02).
  const typeName = (t: string) => {
    setName(t);
    if (!t.trim()) {
      setOwnBrand(false);
      set({ brand: "", model: "" });
    } else if (ownBrand) set({ model: t.trim() });
    else set(match.split(t));
  };
  const typeBrand = (brand: string) => {
    // From here on the field holds only the model.
    if (!ownBrand) setName(value.model);
    setOwnBrand(true);
    set({ brand });
  };
  // Our own list, not a <datalist>: browsers hide every option that does not
  // contain the text as typed, so «samsung a54» never showed «Samsung Galaxy A54».
  const words = name.split(/\s+/).map((w) => w.toLowerCase()).filter(Boolean);
  const offered = !name.trim()
    ? []
    : (ownBrand
        ? match.modelNames(value.brand).filter((n) => words.every((w) => n.toLowerCase().includes(w)))
        : match.suggest(name)
      )
        .filter((n) => n !== name.trim())
        .slice(0, SUGGESTED);
  const showList = listOpen && offered.length > 0;
  // One suggestion left is the obvious choice: Enter or Tab takes it, no click.
  const sole = offered.length === 1;
  const current = active >= 0 ? active : sole ? 0 : -1;
  const choose = (n: string) => {
    typeName(n);
    setListOpen(false);
    setActive(-1);
  };
  const onModelKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (e.key === "Tab" && !e.shiftKey && sole) {
      // The focus moves on as usual; the model is completed on the way.
      choose(offered[0]);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % offered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a <= 0 ? offered.length - 1 : a - 1));
    } else if (e.key === "Enter" && current >= 0) {
      e.preventDefault();
      choose(offered[current]);
    } else if (e.key === "Escape") {
      setListOpen(false);
    }
  };
  const correction = ownBrand ? null : match.correction(name);
  const brandHint = ownBrand ? match.brandLookalike(value.brand) : null;
  const askBrand = ownBrand || (!!name.trim() && !value.brand);
  return (
    <>
      {chips}
      <SelectTiles label="Tipo" name="device-type" columns={4} options={TYPE_OPTIONS} value={value.type} onChange={(type) => set({ type })} />
      <div className={styles.grid2}>
        <div>
          <TextField
            name="device-model"
            label="Modelo"
            required
            placeholder="iPhone 14 Pro, Galaxy A54…"
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={`${listId}-models`}
            value={name}
            onChange={(e) => {
              typeName(e.target.value);
              setListOpen(true);
              setActive(-1);
            }}
            onFocus={() => setListOpen(true)}
            onBlur={() => setListOpen(false)}
            onKeyDown={onModelKey}
          />
          {showList && (
            <ul id={`${listId}-models`} className={styles.results} role="listbox" aria-label="Sugerencias del catálogo">
              {offered.map((n, i) => (
                <li key={n} role="option" aria-selected={i === current}>
                  <button
                    type="button"
                    tabIndex={-1}
                    className={styles.result}
                    // Before the field's blur closes the list.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(n)}
                    onMouseEnter={() => setActive(i)}
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {correction && (
            <p className={styles.muted}>
              ¿Es «{correction}»?{" "}
              <button type="button" className={styles.linkButton} onClick={() => typeName(correction)}>
                Usar «{correction}»
              </button>
            </p>
          )}
          {!askBrand && value.brand && (
            <p className={styles.muted}>
              Marca: {value.brand}.
              {sameName(value.model) !== sameName(name) && !sameName(name).endsWith(sameName(value.model)) && (
                <> Se guarda como «{value.model}».</>
              )}{" "}
              <button type="button" className={styles.linkButton} onClick={() => typeBrand(value.brand)}>
                Cambiar la marca
              </button>
            </p>
          )}
        </div>
        {askBrand && (
          <div>
            <TextField
              name="device-brand"
              label="Marca"
              required
              hint={ownBrand ? undefined : "No la reconozco por el modelo."}
              list={`${listId}-brands`}
              value={value.brand}
              onChange={(e) => typeBrand(e.target.value)}
            />
            <datalist id={`${listId}-brands`}>
              {match.brandNames().map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {brandHint && (
              <p className={styles.muted}>
                Ya existe «{brandHint}».{" "}
                <button type="button" className={styles.linkButton} onClick={() => typeBrand(brandHint)}>
                  Usar «{brandHint}»
                </button>
              </p>
            )}
          </div>
        )}
        <TextField
          label="IMEI / nº de serie · opcional"
          hint="Marca *#06# en el móvil para verlo."
          autoComplete="off"
          value={value.imei}
          onChange={(e) => set({ imei: cleanImei(e.target.value) })}
        />
      </div>
      <div className={styles.group}>
        <SegmentedControl
          label="Desbloqueo"
          labelNote="· se guarda cifrado"
          name="device-unlock"
          options={UNLOCK_OPTIONS}
          value={value.unlock}
          onChange={(unlock) => set({ unlock })}
        />
        {value.unlock === "code" && (
          <TextField
            name="device-code"
            label="PIN o contraseña"
            hint="Vacío: se guarda como que no tiene."
            autoComplete="off"
            maxLength={64}
            value={value.code}
            onChange={(e) => set({ code: e.target.value })}
          />
        )}
        {value.unlock === "pattern" && (
          <div className={styles.pattern}>
            <PatternLock value={value.pattern} onChange={(pattern) => set({ pattern })} />
            <TextField
              name="device-pattern"
              label="O escribe los puntos"
              hint="Del 1 al 9, de izquierda a derecha y de arriba abajo: 1-5-9-6."
              autoComplete="off"
              inputMode="numeric"
              value={value.pattern}
              onChange={(e) => set({ pattern: dashDots(e.target.value) })}
            />
          </div>
        )}
      </div>
    </>
  );
}
