import { DatePicker, TimeField, isoDay } from "@/components/ui";
import type { AppointmentDraft } from "./intake";
import styles from "./Intake.module.css";

/** Design R5 A·05: the hours a client usually comes. */
const USUAL_HOURS = ["10:00", "13:30", "17:30", "19:00"];

/** When the client is expected, so the day keeps room for the repair. All optional. */
export function AppointmentFields({
  value,
  onChange,
  onClear,
}: {
  value: AppointmentDraft;
  onChange: (a: AppointmentDraft) => void;
  /** «Quitar cita», offered once something is filled in. */
  onClear?: () => void;
}) {
  const filled = Boolean(value.date || value.time || value.note.trim());
  return (
    <fieldset className={styles.appointment} data-field="appointment-date">
      <legend className={styles.label}>
        Cita con el cliente <span className={styles.muted}>· opcional, sale en el Panel ese día</span>
      </legend>
      {onClear && filled && (
        <button type="button" className={`${styles.link} ${styles.clearAppointment}`} onClick={onClear}>
          Quitar cita
        </button>
      )}
      <div className={styles.appointmentRow}>
        <DatePicker
          label="Día"
          name="appointment-date"
          quick
          min={isoDay(new Date())}
          value={value.date}
          onChange={(date) => onChange({ ...value, date })}
        />
        <TimeField
          label="Hora"
          labelNote="· opcional"
          name="appointment-time"
          allDay
          quick={USUAL_HOURS}
          value={value.time}
          onChange={(time) => onChange({ ...value, time })}
        />
      </div>
      <label className={styles.group}>
        <span className={styles.label}>Nota de la cita</span>
        <input
          name="appointment-note"
          className={styles.input}
          maxLength={200}
          placeholder="Ej.: viene a dejarlo por la mañana"
          value={value.note}
          onChange={(e) => onChange({ ...value, note: e.target.value })}
        />
      </label>
    </fieldset>
  );
}
