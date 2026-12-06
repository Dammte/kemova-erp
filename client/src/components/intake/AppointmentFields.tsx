import type { AppointmentDraft } from "./intake";
import styles from "./Intake.module.css";

/** When the client is expected, so the day keeps room for the repair. All optional. */
export function AppointmentFields({
  value,
  onChange,
}: {
  value: AppointmentDraft;
  onChange: (a: AppointmentDraft) => void;
}) {
  return (
    <fieldset className={styles.appointment} data-field="appointment-date">
      <legend className={styles.label}>
        Cita con el cliente <span className={styles.muted}>· opcional, sale en el Panel ese día</span>
      </legend>
      <div className={styles.appointmentRow}>
        <label className={styles.group}>
          <span className={styles.label}>Día</span>
          <input
            type="date"
            name="appointment-date"
            className={styles.input}
            value={value.date}
            onChange={(e) => onChange({ ...value, date: e.target.value })}
          />
        </label>
        <label className={styles.group}>
          <span className={styles.label}>
            Hora <span className={styles.muted}>· sin hora: todo el día</span>
          </span>
          <input
            type="time"
            name="appointment-time"
            className={styles.input}
            value={value.time}
            onChange={(e) => onChange({ ...value, time: e.target.value })}
          />
        </label>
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
