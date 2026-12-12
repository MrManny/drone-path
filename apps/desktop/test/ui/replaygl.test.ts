import { describe, expect, it, vi } from 'vitest';
import { createReplayProgram } from '../../ui/lib/replaygl.js';

function makeMockGl({ compiles = true, links = true } = {}) {
  const program = { name: 'program' };
  return {
    program,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    createProgram: vi.fn(() => program),
    createShader: vi.fn((kind: number) => ({ kind })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => compiles),
    getShaderInfoLog: vi.fn(() => 'ERROR: 0:1: syntax error'),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => links),
    getProgramInfoLog: vi.fn(() => 'varying mismatch'),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
  };
}

function create(gl: ReturnType<typeof makeMockGl>) {
  return createReplayProgram(gl as unknown as WebGL2RenderingContext, 'vertex', 'fragment');
}

describe('createReplayProgram', () => {
  it('links both shaders into a program and releases the shader objects', () => {
    const gl = makeMockGl();

    expect(create(gl)).toBe(gl.program);
    expect(gl.shaderSource).toHaveBeenCalledWith({ kind: gl.VERTEX_SHADER }, 'vertex');
    expect(gl.shaderSource).toHaveBeenCalledWith({ kind: gl.FRAGMENT_SHADER }, 'fragment');
    expect(gl.attachShader).toHaveBeenCalledTimes(2);
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);
    expect(gl.deleteProgram).not.toHaveBeenCalled();
  });

  it('throws with the compiler log and deletes the program when a shader fails to compile', () => {
    const gl = makeMockGl({ compiles: false });

    expect(() => create(gl)).toThrow('unable to compile replay shader: ERROR: 0:1: syntax error');
    expect(gl.deleteShader).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledWith(gl.program);
    expect(gl.linkProgram).not.toHaveBeenCalled();
  });

  it('throws with the linker log and releases the program and shaders when linking fails', () => {
    const gl = makeMockGl({ links: false });

    expect(() => create(gl)).toThrow('unable to link replay program: varying mismatch');
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);
    expect(gl.deleteProgram).toHaveBeenCalledWith(gl.program);
  });

  it('throws when the context cannot allocate a program', () => {
    const gl = makeMockGl();
    gl.createProgram.mockReturnValueOnce(null as unknown as typeof gl.program);

    expect(() => create(gl)).toThrow('unable to create replay program');
    expect(gl.createShader).not.toHaveBeenCalled();
  });
});
