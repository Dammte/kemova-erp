"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { CircleEllipsis, Grid3x3, Hash, Laptop, LockOpen, Plus, Smartphone, Tablet } from "lucide-react";
import { SegmentedControl, SelectCards, SelectTiles, TextField, type ChoiceOption } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { DEVICE_TYPE_LABEL } from "@/components/orders/orderDetail";
import PatternLock from "@/components/serviceOrders/PatternLock";
import { DEVICE_TYPES, EMPTY_DEVICE, UNLOCKS, cleanImei, isKnown, type KnownDevice, type NewDevice } from "./intake";
import { ModelMatch, type KnownBrand, type KnownModel } from "./modelMatch";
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
const typeIcon = (type: string, size: number) => (TYPE_ICON[type] ?? TYPE_ICON.otro)(size);

const TYPE_OPTIONS = DEVICE_TYPES.map(([value, label]) => ({ value, label, icon: typeIcon(value, 24) }));
const UNLOCK_ICON = { none: LockOpen, code: Hash, pattern: Grid3x3 };
const UNLOCK_OPTIONS = UNLOCKS.map(([value, label]) => {
  const Icon = UNLOCK_ICON[value];
  return { value, label, icon: <Icon size={16} aria-hidden /> };
});

/** "159" or "1 5 9" typed by hand become the stored "1-5-9". */
export const dashDots = (s: string) => s.replace(/[^1-9]/g, "").split("").slice(0, 9).join("-");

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
  const [catalog, setCatalog] = useState<{ brands: KnownBrand[]; models: KnownModel[] }>({ brands: [], models: [] });
  const listId = useId();

  // The catalogue's brands and models, to suggest names and the device type.
  useEffect(() => {
    let live = true;
    const read = <T,>(url: string) =>
      apiFetch(url)
        .then(async (res) => (res.ok ? ((await res.json()) as T[]) : []))
        .catch(() => [] as T[]);
    Promise.all([read<KnownBrand>(`${API_URL}/brands`), read<KnownModel>(`${API_URL}/models`)]).then(([brands, models]) => {
      if (live) setCatalog({ brands, models });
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
  const brandHint = match.brandLookalike(value.brand);
  const modelHint = match.modelLookalike(value.brand, value.model);
  return (
    <>
      {chips}
      <SelectTiles label="Tipo" name="device-type" columns={4} options={TYPE_OPTIONS} value={value.type} onChange={(type) => set({ type })} />
      <div className={styles.grid2}>
        <div>
          <TextField
            name="device-brand"
            label="Marca"
            required
            list={`${listId}-brands`}
            value={value.brand}
            onChange={(e) => set({ brand: e.target.value })}
          />
          <datalist id={`${listId}-brands`}>
            {match.brandNames().map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {brandHint && (
            <p className={styles.muted}>
              Ya existe «{brandHint}».{" "}
              <button type="button" className={styles.linkButton} onClick={() => set({ brand: brandHint })}>
                Usar «{brandHint}»
              </button>
            </p>
          )}
        </div>
        <div>
          <TextField
            name="device-model"
            label="Modelo"
            required
            list={`${listId}-models`}
            value={value.model}
            onChange={(e) => set({ model: e.target.value })}
          />
          <datalist id={`${listId}-models`}>
            {match.modelNames(value.brand).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {modelHint && (
            <p className={styles.muted}>
              Ya existe «{modelHint}».{" "}
              <button type="button" className={styles.linkButton} onClick={() => set({ model: modelHint })}>
                Usar «{modelHint}»
              </button>
            </p>
          )}
        </div>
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
