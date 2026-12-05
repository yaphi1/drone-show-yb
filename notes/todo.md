Todo

- Remove next.js favicon and hide nextjs debug icon by default
- Check if we're using WebGPU by default. If not, use WebGPU as the renderer.
- Set up multiple instances of drones
- Make drone's light glow using luminescence (or whatever it's called) and a bloom pass
- Get coordinates of model vertices of a large model. For now, the model can be a large version of the drone. These coordinates will be used to create a formation for a drone light show. Instances of the drones will fly to a subset of the points at these coordinates. We'll use just enough drone instances to make the shape obvious but not so many drones that they collide.
- Add grid floor with cyan glowing grid lines
- Add dark background and change environment preset to be appropriate for a night sky without stars.
