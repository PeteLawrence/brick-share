import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Search } from "lucide-react";
import { digits, validBarcode } from "../barcode.mjs";

async function makeReader() {
  const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] =
    await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
  return new BrowserMultiFormatOneDReader(
    new Map([
      [
        DecodeHintType.POSSIBLE_FORMATS,
        [
          BarcodeFormat.EAN_13,
          BarcodeFormat.UPC_A,
          BarcodeFormat.EAN_8,
          BarcodeFormat.ITF,
        ],
      ],
    ]),
  );
}
export function Scanner({ api, pick, back }) {
  const video = useRef(),
    file = useRef(),
    run = useRef(0),
    camera = useRef(),
    interval = useRef();
  const [code, C] = useState(""),
    [mode, M] = useState("idle"),
    [error, E] = useState(""),
    [fallback, F] = useState(false);
  function stop() {
    run.current++;
    clearInterval(interval.current);
    camera.current?.getTracks().forEach((t) => t.stop());
    camera.current = null;
    if (video.current) video.current.srcObject = null;
  }
  function cancel() {
    stop();
    M("idle");
  }
  useEffect(() => {
    function hide() {
      if (document.hidden && camera.current) cancel();
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, []);
  async function lookup(value) {
    stop();
    const token = run.current;
    const barcode = digits(value);
    C(barcode);
    F(false);
    E("");
    if (!validBarcode(barcode)) {
      M("idle");
      E(
        "Check all digits, including the last digit. Use an 8, 12, 13 or 14-digit barcode.",
      );
      return;
    }
    M("loading");
    try {
      const result = await api("barcode", { barcode });
      if (token !== run.current) return;
      if (result.title) {
        pick(result);
        return;
      }
      E(result.warning);
    } catch (e) {
      if (token !== run.current) return;
      E(e.message);
    }
    F(true);
    M("idle");
  }
  async function scan() {
    stop();
    const token = run.current;
    E("");
    F(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      E(
        "Camera access needs HTTPS or localhost. Choose a photo or enter the number below.",
      );
      M("idle");
      return;
    }
    M("camera");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      if (token !== run.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      camera.current = stream;
      const v = video.current;
      v.srcObject = stream;
      await v.play();
      const reader = await makeReader();
      if (token !== run.current) return;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      interval.current = setInterval(() => {
        if (!v.videoWidth || token !== run.current) return;
        canvas.width = v.videoWidth;
        canvas.height = Math.round(v.videoHeight * 0.46);
        ctx.drawImage(
          v,
          0,
          (v.videoHeight - canvas.height) / 2,
          canvas.width,
          canvas.height,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        let value;
        try {
          value = reader.decodeFromCanvas(canvas).getText();
        } catch {
          return;
        }
        if (validBarcode(value)) lookup(value);
      }, 220);
    } catch (e) {
      if (token !== run.current) return;
      cancel();
      E(
        e.name === "NotAllowedError"
          ? "Allow camera access to scan, or use a photo or the number below."
          : "Camera unavailable. Try a barcode photo or enter the number.",
      );
    }
  }
  async function fromFile(e) {
    const selected = e.target.files?.[0];
    if (!selected) return;
    e.target.value = "";
    stop();
    const token = run.current;
    E("");
    F(false);
    M("reading");
    const url = URL.createObjectURL(selected);
    try {
      const reader = await makeReader();
      const result = await reader.decodeFromImageUrl(url);
      if (token === run.current) lookup(result.getText());
    } catch {
      if (token === run.current) {
        M("idle");
        E(
          "Couldn’t read the barcode. Try a closer, well-lit image with the bars upright.",
        );
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return (
    <>
      <p>
        Scan the product’s UPC or EAN. Only the digits are sent for lookup.
        Camera images stay on your device.
      </p>
      <div className="scanner" hidden={mode !== "camera"}>
        <video muted playsInline ref={video} />
      </div>
      {mode === "camera" ? (
        <>
          <small>
            Center the barcode inside the frame with the bars upright.
          </small>
          <button className="outline" onClick={cancel}>
            Stop camera
          </button>
        </>
      ) : (
        <button className="primary" disabled={mode !== "idle"} onClick={scan}>
          <Camera />
          Start camera
        </button>
      )}
      <input
        type="file"
        aria-label="Barcode photo"
        accept="image/*"
        hidden
        ref={file}
        onChange={fromFile}
      />
      <button
        className="outline"
        disabled={mode === "reading" || mode === "loading"}
        onClick={() => file.current.click()}
      >
        <ImagePlus />
        Read barcode from photo
      </button>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(code);
        }}
      >
        <label>
          Barcode number
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={32}
            value={code}
            onChange={(e) => {
              C(e.target.value);
              E("");
              F(false);
            }}
            placeholder="UPC, EAN or GTIN"
            disabled={["loading", "reading"].includes(mode)}
          />
        </label>
        <button
          className="primary"
          disabled={!code || mode === "loading" || mode === "reading"}
        >
          <Search />
          {mode === "loading"
            ? "Looking up…"
            : mode === "reading"
              ? "Reading photo…"
              : "Find product"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {fallback && (
        <button
          className="primary"
          onClick={() => pick({ kind: "Other", barcode: digits(code) })}
        >
          Add a box photo or search for a cover
        </button>
      )}
      {fallback && (
        <button
          className="outline"
          onClick={() => pick({ kind: "Other", barcode: digits(code) })}
        >
          Enter product details manually
        </button>
      )}
      <button onClick={back}>Back to Add set</button>
    </>
  );
}

export function Cover({ item }) {
  const images = item.images || [item.cover].filter(Boolean);
  const [at, A] = useState(0);
  const [failed, D] = useState([]);
  const [skip, S] = useState(false);
  const available = images.filter((src) => !failed.includes(src));
  const image = available[at % available.length];
  return (
    <>
      {item.source && (
        <p>
          <strong>{item.source}</strong> · Review the details before saving.
          Piece count and age may be estimates.
        </p>
      )}
      {image && (
        <div className="cover">
          <input type="hidden" name="cover" value={skip ? "" : image} />
          {!skip && (
            <img
              src={image}
              alt="Product cover"
              referrerPolicy="no-referrer"
              onError={() => D((f) => [...f, image])}
            />
          )}
          <div className="between">
            {!skip && available.length > 1 && (
              <button type="button" onClick={() => A(at + 1)}>
                Next photo ({1 + (at % available.length)}/{available.length})
              </button>
            )}
            <button type="button" onClick={() => S(!skip)}>
              {skip ? "Use product photo" : "Skip photo"}
            </button>
          </div>
          <small>External product photo. Use only if permitted.</small>
        </div>
      )}
    </>
  );
}
