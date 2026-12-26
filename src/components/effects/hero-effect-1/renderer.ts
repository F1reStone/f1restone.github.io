/// <reference types="@webgpu/types" />
import {
  compile,
  setup,
  render as renderSource,
  type ShaderFrame,
  type ShaderState,
} from './source';
import type { HeroEffect1Options } from './types';

/** Supplies the canvas, GPU device and millisecond clock normally provided by Figma. */
export async function createHeroEffect1(
  host: HTMLElement,
  options: HeroEffect1Options,
  quality: string,
  signal: AbortSignal,
  onFailure: () => void
) {
  if (!navigator.gpu) throw new Error('WebGPU unavailable');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter || signal.aborted) throw new Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  if (signal.aborted) {
    device.destroy();
    throw new Error('Effect disconnected');
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    throw new Error('WebGPU canvas unavailable');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  const light = quality === 'light';
  const pixels = light ? 800_000 : quality === 'balanced' ? 1_500_000 : 2_600_000;
  let disposed = false;
  let frame: ShaderFrame;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    frame?.state.vertexBuffer?.destroy();
    frame?.state.indexBuffer?.destroy();
    frame?.state.uniformBuf?.destroy();
    frame?.state.msaaTexture?.destroy();
    frame?.state.depthTexture?.destroy();
    context.unconfigure();
    device.destroy();
    canvas.remove();
  };
  const fail = () => {
    if (!disposed) {
      onFailure();
      dispose();
    }
  };
  void device.lost.then(fail);
  device.addEventListener('uncapturederror', fail, { signal });
  signal.addEventListener('abort', dispose, { once: true });

  const render = () => {
    if (disposed) return;
    frame.output = context.getCurrentTexture();
    renderSource(device, frame);
  };
  const resize = () => {
    if (disposed) return;
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    // Limit the drawing buffer independently of the CSS size.
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(pixels / (width * height)),
      device.limits.maxTextureDimension2D / Math.max(width, height)
    );
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    if (canvas.width === w && canvas.height === h && frame.state.outputView) return;
    canvas.width = w;
    canvas.height = h;
    render();
  };
  try {
    context.configure({ device, format, alphaMode: 'premultiplied', colorSpace: 'srgb' });
    const state = {} as ShaderState;
    // Setup only builds geometry and does not require a live canvas texture.
    device.pushErrorScope('validation');
    setup(device, { state }, light ? 64 : quality === 'balanced' ? 88 : 112);
    await compile(device, state, format, light ? 1 : 4);
    if (disposed) throw new Error('Effect disconnected');
    frame = { state, output: context.getCurrentTexture(), time: 0, params: options };
    host.append(canvas);
    resize();
    const error = await device.popErrorScope();
    if (error) throw new Error(error.message);
    if (signal.aborted || disposed) throw new Error('Effect disconnected');
    return {
      canvas,
      resize,
      render,
      dispose,
      advance(delta: number) {
        // Figma frame.time is milliseconds. No additional speed multiplier or time wrapping.
        frame.time += delta * 1000;
        render();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
