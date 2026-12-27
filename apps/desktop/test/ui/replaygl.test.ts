import { describe, expect, it } from 'vitest';
import { createReplayProgram } from '../../ui/lib/replaygl.js';
import { makeMockGl } from './harness.js';

function create(gl: ReturnType<typeof makeMockGl>) {
  return createReplayProgram(gl.context, 'vertex', 'fragment');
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
    gl.createProgram.mockReturnValueOnce(null);

    expect(() => create(gl)).toThrow('unable to create replay program');
    expect(gl.createShader).not.toHaveBeenCalled();
  });
});
