import { useState } from "react";
import { IconUpload } from "@tabler/icons-react";

type ParsedKind = "replay" | "metric" | "scan" | "alerts_jsonl" | "markdown" | "unknown";

type SampleRef = { name: string; url: string };

function detectAndParse(name: string, text: string): { kind: ParsedKind; data: any; error?: string } {
  const trimmed = text.trim();
  if (!trimmed) return { kind: "unknown", data: null, error: "File is empty." };
  if (name.endsWith(".md")) {
    return { kind: "markdown", data: trimmed };
  }
  if (name.endsWith(".jsonl") || (!trimmed.startsWith("{") && !trimmed.startsWith("[") && trimmed.includes("\n{"))) {
    const rows = [];
    for (const [idx, line] of trimmed.split("\n").entries()) {
      const l = line.trim();
      if (!l) continue;
      try {
        rows.push(JSON.parse(l));
      } catch {
        return { kind: "unknown", data: null, error: `Malformed JSONL on line ${idx + 1}.` };
      }
    }
    if (rows.length === 0) return { kind: "unknown", data: null, error: "No valid JSONL records found." };
    return { kind: "alerts_jsonl", data: rows };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { kind: "unknown", data: null, error: "Malformed JSON file." };
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    if ("predictedPrice" in parsed && "onchainPrice" in parsed && Array.isArray(parsed.timeline)) {
      return { kind: "replay", data: parsed };
    }
    if ("pool" in parsed && Array.isArray(parsed.reserves)) {
      return { kind: "scan", data: parsed };
    }
    if ("kind" in parsed && "record" in parsed && "asset" in parsed) {
      return { kind: "alerts_jsonl", data: [parsed] };
    }
  }
  if (Array.isArray(parsed) && parsed.length > 0 && "printToMove" in parsed[0]) {
    return { kind: "metric", data: parsed };
  }
  return { kind: "unknown", data: null, error: "Unrecognized thinice output schema." };
}

export function ImportViewer({ samples }: { samples: SampleRef[] }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [kind, setKind] = useState<ParsedKind | null>(null);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [assetFilter, setAssetFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [dragging, setDragging] = useState(false);

  const loadContent = (name: string, text: string) => {
    setFileName(name);
    const res = detectAndParse(name, text);
    if (res.error) {
      setKind(null);
      setData(null);
      setError(res.error);
      return;
    }
    setError(null);
    setKind(res.kind);
    setData(res.data);
  };

  const onFile = async (file: File) => {
    const text = await file.text();
    loadContent(file.name, text);
  };

  const onLoadSample = async (s: SampleRef) => {
    try {
      const r = await fetch(s.url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      loadContent(s.name, await r.text());
    } catch (e) {
      setError(`Could not load sample ${s.name}: ${String(e)}`);
    }
  };

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void onFile(f);
        }}
        className={`rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
          dragging ? "border-[#4F46E5] bg-[#EEF2FF]" : "border-[#D1D5DB] bg-white"
        }`}
      >
        <IconUpload size={22} stroke={1.5} className="mx-auto text-[#6B7280]" />
        <p className="mt-2 text-[14px] text-[#1E2433]">
          Drop a thinice JSON or JSONL file here (processed client-side only).
        </p>
        <label className="mt-3 inline-block cursor-pointer rounded-lg border border-[#ECEEF2] px-4 py-2 text-[13px] font-medium text-[#4F46E5] hover:border-[#4F46E5]">
          Choose file
          <input
            type="file"
            accept=".json,.jsonl,.md,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
          />
        </label>
        {samples.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[12px]">
            <span className="text-[#6B7280]">Samples:</span>
            {samples.map((s) => (
              <button
                key={s.name}
                type="button"
                onClick={() => void onLoadSample(s)}
                className="cursor-pointer rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
              >
                {s.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
          {error}
        </div>
      )}

      {kind && data && (
        <div className="rounded-xl border border-[#ECEEF2] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF2] pb-3">
            <div className="text-[14px] font-medium text-[#1E2433]">
              {fileName} <span className="ml-2 font-normal text-[#6B7280]">detected: {kind}</span>
            </div>
            {(kind === "alerts_jsonl" || kind === "scan" || kind === "metric") && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Filter asset..."
                  value={assetFilter}
                  onChange={(e) => setAssetFilter(e.target.value)}
                  className="rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12.5px] focus:border-[#4F46E5] focus:outline-none"
                />
                {kind === "alerts_jsonl" && (
                  <select
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value)}
                    aria-label="Filter severity"
                    className="rounded-md border border-[#ECEEF2] bg-white px-2.5 py-1 text-[12.5px]"
                  >
                    <option value="all">All severities</option>
                    <option value="critical">critical</option>
                    <option value="warning">warning</option>
                    <option value="info">info</option>
                  </select>
                )}
              </div>
            )}
          </div>

          {kind === "markdown" && (
            <pre className="overflow-x-auto whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#374151]">{data}</pre>
          )}

          {kind === "replay" && (
            <div className="space-y-2 text-[13px] text-[#374151]">
              <div>Predicted price raw: <span className="font-mono">{data.predictedPrice}</span></div>
              <div>On-chain price raw: <span className="font-mono">{data.onchainPrice}</span></div>
              <div>Error: {Number(data.errorPct).toFixed(4)}%</div>
              <div className="pt-2 divide-y divide-[#ECEEF2] rounded-lg border border-[#ECEEF2]">
                {data.timeline.map((ev: any, i: number) => (
                  <div key={i} className="px-3 py-2">
                    <span className="font-medium text-[#1E2433]">{ev.kind}</span> · {ev.t}
                    <div className="text-[12px] text-[#6B7280]">{ev.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {kind === "metric" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-[#ECEEF2] text-[#6B7280]">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Asset</th>
                    <th className="py-2 pr-4 font-medium">Empty %</th>
                    <th className="py-2 pr-4 font-medium">k=2</th>
                    <th className="py-2 pr-4 font-medium">k=10</th>
                    <th className="py-2 font-medium">k=100</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF2]">
                  {data
                    .filter((r: any) => !assetFilter || String(r.asset).toLowerCase().includes(assetFilter.toLowerCase()))
                    .map((r: any, i: number) => (
                      <tr key={i}>
                        <td className="py-2 pr-4 font-medium text-[#1E2433]">{r.asset}</td>
                        <td className="py-2 pr-4">{Number(r.pctEmptyBuckets).toFixed(1)}%</td>
                        <td className="py-2 pr-4">${Number(r.printToMove.k2).toFixed(2)}</td>
                        <td className="py-2 pr-4">${Number(r.printToMove.k10).toFixed(2)}</td>
                        <td className="py-2">${Number(r.printToMove.k100).toFixed(2)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {kind === "scan" && (
            <div className="space-y-2 text-[13px]">
              <div className="text-[#374151]">
                Pool: <span className="font-mono">{data.pool}</span> · Status: {data.status} · Worst: {data.worst}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-[#ECEEF2] text-[#6B7280]">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Asset</th>
                      <th className="py-2 pr-4 font-medium">cF</th>
                      <th className="py-2 pr-4 font-medium">Max Drain</th>
                      <th className="py-2 pr-4 font-medium">Ratio</th>
                      <th className="py-2 font-medium">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2]">
                    {data.reserves
                      .filter((r: any) => !assetFilter || String(r.asset).toLowerCase().includes(assetFilter.toLowerCase()))
                      .map((r: any, i: number) => (
                        <tr key={i}>
                          <td className="py-2 pr-4 font-medium text-[#1E2433]">{r.asset}</td>
                          <td className="py-2 pr-4">{Number(r.cFactor).toFixed(2)}</td>
                          <td className="py-2 pr-4">${Number(r.maxDrainUsd).toLocaleString("en-US")}</td>
                          <td className="py-2 pr-4">{Number(r.exploitability).toFixed(1)}</td>
                          <td className="py-2 font-medium text-[#4F46E5]">{r.grade}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {kind === "alerts_jsonl" && (
            <div className="divide-y divide-[#ECEEF2] rounded-lg border border-[#ECEEF2]">
              {data
                .filter((a: any) => {
                  const assetStr = typeof a.asset === "string" ? a.asset : a.asset?.code ?? "";
                  const okAsset = !assetFilter || assetStr.toLowerCase().includes(assetFilter.toLowerCase());
                  const okSev = severityFilter === "all" || a.severity === severityFilter;
                  return okAsset && okSev;
                })
                .map((a: any, i: number) => (
                  <div key={i} className="px-3.5 py-2.5 text-[12.5px]">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium text-[#1E2433]">{a.kind}</span>
                      <span className="text-[#6B7280]">{a.t}</span>
                    </div>
                    <div className="mt-0.5 text-[#6B7280]">{a.evidence ?? a.detail ?? ""}</div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
