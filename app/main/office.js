// Uses the copy of Microsoft PowerPoint installed on the PC (through PowerShell + COM)
// to render slides exactly, or to convert old .ppt files to .pptx.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EXPORT_PS = String.raw`
param([string]$In, [string]$Out)
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$pres = $null
try {
  $pres = $app.Presentations.Open($In, -1, 0, 0)
  [Console]::Out.WriteLine("BP-PROGRESS 0 " + $pres.Slides.Count)
  $w = 1920
  $h = [int](1920 * $pres.PageSetup.SlideHeight / $pres.PageSetup.SlideWidth)
  $result = @()
  foreach ($s in $pres.Slides) {
    $f = Join-Path $Out ("slide{0:D3}.png" -f $s.SlideIndex)
    $s.Export($f, "PNG", $w, $h)
    [Console]::Out.WriteLine("BP-PROGRESS " + $s.SlideIndex + " " + $pres.Slides.Count)
    [Console]::Out.Flush()
    $notes = ""
    try { $notes = $s.NotesPage.Shapes.Placeholders(2).TextFrame.TextRange.Text } catch {}
    $t = $s.SlideShowTransition
    $adv = 0
    if ($t.AdvanceOnTime -eq -1) { $adv = $t.AdvanceTime }
    $anim = 0
    try { $anim = $s.TimeLine.MainSequence.Count } catch {}
    $result += [pscustomobject]@{ file = $f; notes = $notes; hidden = ($t.Hidden -eq -1); transition = $t.EntryEffect; advance = $adv; animations = $anim; width = $w; height = $h }
  }
  $json = ConvertTo-Json -InputObject @($result) -Depth 3
  [System.IO.File]::WriteAllText((Join-Path $Out "slides.json"), $json, [System.Text.Encoding]::UTF8)
} finally {
  if ($pres) { $pres.Close() }
  if ($app.Presentations.Count -eq 0) { $app.Quit() }
}
`;

const CONVERT_PS = String.raw`
param([string]$In, [string]$Out)
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$pres = $null
try {
  $pres = $app.Presentations.Open($In, -1, 0, 0)
  $pres.SaveAs($Out, 24)
} finally {
  if ($pres) { $pres.Close() }
  if ($app.Presentations.Count -eq 0) { $app.Quit() }
}
`;

function runPs(script, args, tmpDir, timeoutMs = 180000, onProgress) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Exact PowerPoint import needs Windows with PowerPoint installed.'));
    const file = path.join(tmpDir, 'bp-' + Date.now() + '.ps1');
    fs.writeFileSync(file, '﻿' + script, 'utf8');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], { windowsHide: true });
    let err = '', out = '';
    ps.stderr.on('data', d => { err += d; });
    // "BP-PROGRESS done total" lines -> slide-by-slide progress
    ps.stdout.on('data', d => { out += d; const lines = out.split(/\r?\n/); out = lines.pop(); for (const l of lines) { const m = l.match(/BP-PROGRESS (\d+) (\d+)/); if (m && onProgress) onProgress(+m[1], +m[2]); } });
    let timer;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { ps.kill(); reject(new Error('PowerPoint took too long to respond.')); }, timeoutMs); };
    const prog = onProgress; onProgress = (a, b) => { arm(); prog && prog(a, b); };
    arm();
    ps.on('close', code => {
      clearTimeout(timer);
      try { fs.unlinkSync(file); } catch (e) {}
      if (code === 0) resolve();
      else if (/80040154|ComObject|Class not registered/i.test(err)) reject(new Error('PowerPoint is not installed on this PC, so Exact import is unavailable. Use Editable import instead.'));
      else reject(new Error('PowerPoint could not open this file. ' + (err.split('\n').find(l => l.trim()) || '')));
    });
  });
}

// PowerPoint can only do one export at a time reliably: queue them.
let pptQueue = Promise.resolve();
function exportSlides(inFile, tmpDir, onProgress) {
  const run = pptQueue.then(() => exportSlidesNow(inFile, tmpDir, onProgress));
  pptQueue = run.catch(() => {});
  return run;
}
async function exportSlidesNow(inFile, tmpDir, onProgress) {
  const out = path.join(tmpDir, 'pptx-' + Date.now());
  fs.mkdirSync(out, { recursive: true });
  await runPs(EXPORT_PS, [inFile, out], tmpDir, 180000, onProgress);
  const raw = fs.readFileSync(path.join(out, 'slides.json'), 'utf8').replace(/^﻿/, '');
  let list = JSON.parse(raw);
  if (!Array.isArray(list)) list = [list];
  return { dir: out, slides: list };
}

async function convertToPptx(inFile, tmpDir) {
  const out = path.join(tmpDir, 'conv-' + Date.now() + '.pptx');
  await runPs(CONVERT_PS, [inFile, out], tmpDir);
  return out;
}

module.exports = { exportSlides, convertToPptx };
