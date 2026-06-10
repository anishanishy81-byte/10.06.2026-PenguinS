interface PlainTextEditorProps {
  value: string | null | undefined;
  placeholder?: string;
  rows?: number;
  className?: string;
}

export default function PlainTextEditor({
  value,
  placeholder,
  rows = 10,
  className = "",
}: PlainTextEditorProps) {
  return (
    <textarea
      value={value ?? ""}
      readOnly
      rows={rows}
      spellCheck={false}
      placeholder={placeholder}
      className={`w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm leading-6 text-slate-100 focus:outline-none resize-none ${className}`}
    />
  );
}
