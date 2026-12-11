import { language, languages } from '../i18n';
export function Language() {
  return (
    <label className="practice-row">
      {
        {
          en: 'Interface language',
          uk: 'Мова інтерфейсу',
          ru: 'Язык интерфейса',
          sk: 'Jazyk rozhrania',
        }[language]
      }
      <select
        value={language}
        onChange={(e) => {
          localStorage.setItem('studyos-language', e.target.value);
          location.reload();
        }}
      >
        {Object.entries(languages).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
