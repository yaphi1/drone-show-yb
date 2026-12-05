import * as THREE from "three";
import React from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame, type ObjectMap } from "@react-three/fiber";
import { useRef } from "react";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

type GLTFResult = GLTF &
  ObjectMap & {
    nodes: {
      arms: THREE.Mesh;
      body: THREE.Mesh;
      light: THREE.Mesh;
      propeller: THREE.Mesh;
      propeller002: THREE.Mesh;
      propeller003: THREE.Mesh;
      propeller004: THREE.Mesh;
      propeller_fasteners: THREE.Mesh;
      washer: THREE.Mesh;
    };
    materials: {
      body: THREE.MeshStandardMaterial;
      metal: THREE.MeshStandardMaterial;
    };
  };

export function Model(props: React.JSX.IntrinsicElements["group"]) {
  const { nodes, materials } = useGLTF("/models/drone.glb") as GLTFResult;
  const propellersGroup = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (propellersGroup.current) {
      for (const propeller of propellersGroup.current.children) {
        propeller.rotation.y += delta * 18;
      }
    }
  });

  return (
    <group {...props} dispose={null}>
      <mesh geometry={nodes.arms.geometry} material={materials.body} position={[0, 0.027, 0]} />
      <mesh geometry={nodes.body.geometry} material={materials.body} />
      <mesh geometry={nodes.light.geometry} material={nodes.light.material} />
      <group ref={propellersGroup}>
        <mesh
          geometry={nodes.propeller.geometry}
          material={materials.body}
          position={[0, 0.039, 0.175]}
        />
        <mesh
          geometry={nodes.propeller002.geometry}
          material={materials.body}
          position={[-0.175, 0.039, 0]}
        />
        <mesh
          geometry={nodes.propeller003.geometry}
          material={materials.body}
          position={[0, 0.039, -0.175]}
        />
        <mesh
          geometry={nodes.propeller004.geometry}
          material={materials.body}
          position={[0.175, 0.039, 0]}
        />
      </group>
      <mesh
        geometry={nodes.propeller_fasteners.geometry}
        material={materials.metal}
        position={[0, 0.033, 0]}
      />
      <mesh geometry={nodes.washer.geometry} material={materials.body} position={[0, 0.033, 0]} />
    </group>
  );
}

useGLTF.preload("/models/drone.glb");
