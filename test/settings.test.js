import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSettings, saveSettings } from '../src/settings.js';

const DEFAULTS = {
  gridDots: false,
  gridGuide: 16,
  ruler: false,
  paletteMark: 'none',
  preview: true,
  previewPosition: null,
  previewZoom: 1,
  previewBackground: 'checker',
  layers: true,
  layersPosition: null,
  layersCollapsed: null,
  phoneNoticeClosed: false,
  masksToSelection: true,
  alpha: 255,
  blends: false,
  patternSet: 'standard',
  figure: { kind: 'edge', dots: 1 },
  shapes: [],
  reduce: { kind: 'web216', dither: false },
  pointillize: { amount: 'many', background: 'white' },
  wind: { direction: 'right', power: 'weak' },
  text: {
    font: 'sans-serif', size: 12, weight: 'normal', bold: false, italic: false, underline: false,
    outline: false, shadow: false, smooth: false, fills: false, newLayer: false, previewZoom: 0, align: 'left',
  },
  zoom: null,
  pencil: { width: 1, height: 1 },
  eraser: { width: 2, height: 2 },
  newImage: { width: 96, height: 64, fill: 'white' },
  fore: { r: 0, g: 0, b: 0 },
  back: { r: 255, g: 255, b: 255 },
};

function memoryStorage(initial = null) {
  let value = initial;
  return { getItem: () => value, setItem: (_, next) => { value = next; } };
}

test('保存した設定を読み戻す', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), DEFAULTS);
  const settings = {
    gridDots: true,
    gridGuide: 0,
    ruler: true,
    paletteMark: 'used',
    preview: false,
    previewPosition: { x: 1, y: 0.25 },
    previewZoom: 3,
    previewBackground: 'black',
    layers: false,
    layersPosition: { x: 0, y: 1 },
    layersCollapsed: true,
    phoneNoticeClosed: true,
    masksToSelection: false,
    alpha: 94,
    blends: true,
    patternSet: 'hyperCard',
    figure: { kind: 'diamond', dots: 3 },
    shapes: [{ dots: [{ x: 0, y: 0 }, { x: 1, y: -1 }], next: { x: 2, y: 0 } }],
    reduce: { kind: 'gray16', dither: true },
    pointillize: { amount: 'few', background: 'paleSource' },
    wind: { direction: 'left', power: 'strong' },
    text: {
      font: 'Osaka', size: 9, weight: 'thick', bold: true, italic: true, underline: true,
      outline: true, shadow: true, smooth: true, fills: true, newLayer: true, previewZoom: 1, align: 'right',
    },
    newImage: { width: 32, height: 48, fill: 'transparent' },
    zoom: 16,
    pencil: { width: 3, height: 1 },
    eraser: { width: 4, height: 4 },
    fore: { r: 1, g: 128, b: 254 },
    back: null,
  };
  saveSettings(storage, settings);
  assert.deepEqual(loadSettings(storage), settings);
});

test('壊れた設定や使えない保存先では既定値になる', () => {
  assert.deepEqual(loadSettings(memoryStorage('{')), DEFAULTS);
  assert.deepEqual(loadSettings(memoryStorage('{"gridDots":1,"gridGuide":7,"ruler":1,"paletteMark":"all"}')), DEFAULTS);
  const broken = '{"zoom":3,"alpha":0,"blends":1,"pencil":{"width":9},"eraser":2,"fore":"red","back":5,"previewPosition":{"x":2,"y":0},"previewZoom":5,"previewBackground":"red"}';
  assert.deepEqual(loadSettings(memoryStorage(broken)), DEFAULTS);
  assert.deepEqual(loadSettings(null), DEFAULTS);
  saveSettings(null, DEFAULTS);
});
