# General notes

- The scene has 2,191 drones. They use instancing so many repeated meshes can be shown on the screen with a single draw call.
- This app uses TSL so the shaders are much more pleasant to work with than raw WGSL and GLSL.
- This project uses WebGPU by default for performance reasons and WebGL only as a fallback.
