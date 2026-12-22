import { loadCandidates, loadKeyframes } from "../views/perception-view.js?v=12";
import { showPython } from "../views/code-view.js";
import { createPythonClient } from "../compute/python-client.js?v=7";

const $ = key => document.getElementById("parser-" + key);

export async function mountParser(source) {
  let data, closed;
  try {
    [data, { closed }] = await Promise.all([loadCandidates(), loadKeyframes()]);
  } catch { return; } // Keep the paper figures open if the recording is unavailable.
  const evaluate = createPythonClient();
  const gallery = $("options"), preview = $("preview"), canvas = $("result");
  const toggle = $("toggle").querySelector("input");
  const [width, height] = closed.size;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const rgb = new Image();
  rgb.src = "assets/" + closed.source;
  const path = "assets/fridge/sam/candidate-";
  let current, output, program, revision = 0;

  function select(item) {
    current = item;
    for (const button of gallery.children)
      button.setAttribute("aria-pressed", button.value === String(item.index));
    preview.src = path + item.index + ".webp";
    preview.alt = "RGB overlay and binary mask for SAM proposal " + item.index;
    const correct = item.index === data.selected;
    const note = correct ? "Best overlap with the door. Now isolate its hinge." :
      item.index === data.selectedHandle ? "This is the handle. Look for the whole panel." : "Try another mask or reveal the best match.";
    $("message").textContent = `#${item.index} · ${(item.doorIoU * 100).toFixed(1)}% IoU with the annotated door. ${note}`;
    $("refine").textContent = correct ? "Refine in Python →" : "Show door mask";
  }
  for (const item of data.candidates) {
    const button = document.createElement("button");
    button.type = "button";
    button.value = item.index;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", "Inspect SAM mask " + item.index);
    const thumb = new Image();
    thumb.loading = "lazy";
    thumb.src = path + "thumb-" + item.index + ".webp";
    thumb.alt = "";
    button.append(thumb, "#" + item.index);
    button.onclick = () => select(item);
    gallery.append(button);
  }
  function paint(runs, color, radius) {
    ctx.fillStyle = color;
    for (const [start, length] of runs)
      for (let i = start; i < start + length; i++)
        ctx.fillRect(i % width - radius, Math.floor(i / width) - radius, 1 + radius * 2, 1 + radius * 2);
  }
  function draw() {
    ctx.drawImage(rgb, 0, 0, width, height);
    if (toggle.checked) paint(data.hingeDoorRuns, "rgba(37,130,255,.45)", 0);
    if (output) paint(output.runs, "#ceff38", 2);
  }
  function mode(refining) {
    revision++;
    gallery.hidden = preview.hidden = $("refine").hidden = refining;
    $("program").hidden = canvas.hidden = $("back").hidden = $("toggle").hidden = !refining;
    $("question").textContent = refining ? "02 · Extract an edge from mask #" + data.selected :
      "01 · Which mask covers the fridge door?";
  }
  function updateCode() {
    revision++;
    const left = $("edge").value === "left";
    program = left ? source.replaceAll("rightmost", "leftmost").replaceAll("right edge", "left edge")
      .replace("true_indices[-1]", "true_indices[0]") : source;
    showPython($("code"), program);
    output = undefined;
    draw();
    $("run").disabled = false;
    $("message").textContent = left ? "Comparison · index 0 selects the first foreground pixel." :
      "Released Python · index −1 selects the last foreground pixel. Run to highlight the hinge.";
  }
  $("refine").onclick = async () => {
    if (current?.index !== data.selected) return select(data.candidates.find(c => c.index === data.selected));
    const token = ++revision;
    try { await rgb.decode(); }
    catch { $("message").textContent = "RGB unavailable. Reload to retry."; return; }
    if (token !== revision || current.index !== data.selected) return;
    mode(true);
    toggle.checked = true;
    $("edge").value = "right";
    updateCode();
    $("edge").focus({ preventScroll: true });
  };
  $("back").onclick = () => {
    mode(false);
    select(current);
    gallery.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  };
  toggle.onchange = draw;
  $("edge").onchange = updateCode;
  $("run").onclick = async () => {
    const token = ++revision;
    $("run").disabled = true;
    $("message").textContent = "Running NumPy in your browser…";
    try {
      const result = await evaluate({ type: "mask", width, height, runs: data.hingeDoorRuns, source: program });
      if (token !== revision) return;
      output = result;
      draw();
      const name = $("edge").value === "right" ? "Hinge" : "Opposite edge";
      $("message").textContent = `${name} · ${result.pixels} pixels highlighted in lime. Toggle the blue mask to compare.`;
    } catch (error) {
      if (token === revision) $("message").textContent = "Could not run Python. " + error.message;
    } finally {
      if (token === revision) $("run").disabled = false;
    }
  };
  preview.src = rgb.src;
  $("lab").hidden = false;
  $("paper").open = false;
}
