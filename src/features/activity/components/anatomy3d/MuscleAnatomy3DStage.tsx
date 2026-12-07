import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  GestureResponderEvent,
  LayoutChangeEvent,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ExpoWebGLRenderingContext, GLView } from 'expo-gl';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react-native';
import { GlassButton } from '../../../../components/common/GlassButton';
import { MuscleAnatomy3D, resolveMuscleRegions } from '../MuscleAnatomy3D';
import {
  buildAnatomicalRig,
  ensureThreeRuntimePolyfills,
  AnatomicalRig,
} from './buildAnatomicalRig';
import { evaluateExerciseAnimation, getExerciseCameraPreset } from './exerciseAnimations';
import { ExerciseAnimationKey } from './showcaseWorkouts';

export interface MuscleAnatomy3DStageProps {
  exerciseKey: ExerciseAnimationKey;
  primaryMuscles?: string[];
  secondaryMuscles?: string[];
  isPlaying?: boolean;
}

export const MuscleAnatomy3DStage: React.FC<MuscleAnatomy3DStageProps> = ({
  exerciseKey,
  primaryMuscles = [],
  secondaryMuscles = [],
  isPlaying = true,
}) => {
  const [glError, setGlError] = useState<string | null>(null);
  const [isModelReady, setIsModelReady] = useState(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [rotatedForKey, setRotatedForKey] = useState<ExerciseAnimationKey | null>(null);
  const userRotated = rotatedForKey === exerciseKey;

  const handleStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 10 && height > 10) {
      setStageSize((prev) =>
        Math.abs(prev.width - width) > 2 || Math.abs(prev.height - height) > 2
          ? { width, height }
          : prev
      );
    }
  };

  const primarySet = useMemo(() => resolveMuscleRegions(primaryMuscles), [primaryMuscles]);
  const secondarySet = useMemo(() => resolveMuscleRegions(secondaryMuscles), [secondaryMuscles]);

  const exerciseKeyRef = useRef<ExerciseAnimationKey>(exerciseKey);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const primarySetRef = useRef(primarySet);
  const secondarySetRef = useRef(secondarySet);
  const rigRef = useRef<AnatomicalRig | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const rafRef = useRef<number | null>(null);
  const unmountedRef = useRef<boolean>(false);

  const initialPreset = useMemo(() => getExerciseCameraPreset(exerciseKey), [exerciseKey]);
  const targetAzimuthRef = useRef<number>(initialPreset.azimuth);
  const targetPolarRef = useRef<number>(initialPreset.polar);
  const targetDistanceRef = useRef<number>(initialPreset.distance);
  const targetFocusRef = useRef<THREE.Vector3>(new THREE.Vector3(...initialPreset.target));

  const currentAzimuthRef = useRef<number>(initialPreset.azimuth);
  const currentPolarRef = useRef<number>(initialPreset.polar);
  const currentDistanceRef = useRef<number>(initialPreset.distance);
  const currentFocusRef = useRef<THREE.Vector3>(new THREE.Vector3(...initialPreset.target));

  useEffect(() => {
    exerciseKeyRef.current = exerciseKey;
    const preset = getExerciseCameraPreset(exerciseKey);
    targetAzimuthRef.current = preset.azimuth;
    targetPolarRef.current = preset.polar;
    targetDistanceRef.current = preset.distance;
    targetFocusRef.current.set(...preset.target);
  }, [exerciseKey]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    primarySetRef.current = primarySet;
    secondarySetRef.current = secondarySet;
    if (rigRef.current) {
      rigRef.current.updateMuscleHighlights(primarySet, secondarySet);
    }
  }, [primarySet, secondarySet]);

  const dragOriginRef = useRef<{ x: number; y: number; az: number; pol: number }>({
    x: 0,
    y: 0,
    az: initialPreset.azimuth,
    pol: initialPreset.polar,
  });

  const handleResponderGrant = (e: GestureResponderEvent) => {
    dragOriginRef.current = {
      x: e.nativeEvent.pageX,
      y: e.nativeEvent.pageY,
      az: targetAzimuthRef.current,
      pol: targetPolarRef.current,
    };
  };

  const handleResponderMove = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.pageX - dragOriginRef.current.x;
    const dy = e.nativeEvent.pageY - dragOriginRef.current.y;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    targetAzimuthRef.current = dragOriginRef.current.az - dx * 0.011;
    targetPolarRef.current = Math.max(0.35, Math.min(1.5, dragOriginRef.current.pol - dy * 0.008));
    setRotatedForKey(exerciseKeyRef.current);
  };

  const handleResetView = () => {
    const preset = getExerciseCameraPreset(exerciseKeyRef.current);
    targetAzimuthRef.current = preset.azimuth;
    targetPolarRef.current = preset.polar;
    targetDistanceRef.current = preset.distance;
    targetFocusRef.current.set(...preset.target);
    setRotatedForKey(null);
  };

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (rigRef.current) {
        rigRef.current.dispose();
        rigRef.current = null;
      }
      if (rendererRef.current) {
        rendererRef.current.dispose();
        rendererRef.current = null;
      }
    };
  }, []);

  const handleContextCreate = async (gl: ExpoWebGLRenderingContext) => {
    try {
      ensureThreeRuntimePolyfills();
      const isWeb = Platform.OS === 'web';
      const width = Math.max(1, gl.drawingBufferWidth || Math.round(stageSize.width));
      const height = Math.max(1, gl.drawingBufferHeight || Math.round(stageSize.height));

      let renderer: THREE.WebGLRenderer;

      if (isWeb) {
        const webGl = gl as unknown as WebGLRenderingContext & { canvas?: HTMLCanvasElement };
        renderer = new THREE.WebGLRenderer({
          canvas: webGl.canvas,
          context: webGl,
          antialias: true,
          alpha: false,
        });
      } else {
        const canvasShim = {
          width,
          height,
          clientWidth: width,
          clientHeight: height,
          style: {},
          addEventListener: () => {},
          removeEventListener: () => {},
        } as unknown as HTMLCanvasElement;

        const originalPixelStorei = gl.pixelStorei.bind(gl);
        const boundMethodCache = new Map<string | symbol, unknown>();
        const glProxy = new Proxy(gl, {
          get(target, prop) {
            if (prop === 'canvas') return canvasShim;
            if (prop === 'constructor') {
              const ctor = target.constructor as { name?: string } | undefined;
              if (
                (target as unknown as { supportsWebGL2?: boolean }).supportsWebGL2 &&
                ctor?.name !== 'WebGL2RenderingContext'
              ) {
                return { name: 'WebGL2RenderingContext' };
              }
              return ctor;
            }
            if (prop === 'getParameter') {
              return (pname: number) => {
                const res = target.getParameter(pname);
                if (pname === target.VERSION && typeof res !== 'string') {
                  return 'OpenGL ES 3.0';
                }
                return res;
              };
            }
            if (prop === 'pixelStorei') {
              return (pname: number, param: number | boolean) => {
                if (
                  pname === target.UNPACK_FLIP_Y_WEBGL ||
                  pname === target.UNPACK_ALIGNMENT
                ) {
                  originalPixelStorei(pname, param);
                }
              };
            }
            if (prop === 'getContextAttributes') {
              return () => ({
                alpha: false,
                depth: true,
                stencil: false,
                antialias: false,
                premultipliedAlpha: false,
                preserveDrawingBuffer: false,
                ...(typeof target.getContextAttributes === 'function'
                  ? target.getContextAttributes() || {}
                  : {}),
              });
            }
            if (prop === 'getShaderPrecisionFormat') {
              return (shaderType: number, precisionType: number) => {
                try {
                  const res = target.getShaderPrecisionFormat(shaderType, precisionType);
                  if (res && typeof res.precision === 'number') return res;
                } catch {
                  // Fallback precision descriptor
                }
                return { rangeMin: 127, rangeMax: 127, precision: 23 };
              };
            }
            if (boundMethodCache.has(prop)) {
              return boundMethodCache.get(prop);
            }
            const value = Reflect.get(target, prop);
            if (typeof value === 'function') {
              const bound = value.bind(target);
              boundMethodCache.set(prop, bound);
              return bound;
            }
            return value;
          },
        });

        renderer = new THREE.WebGLRenderer({
          canvas: canvasShim,
          context: glProxy as unknown as WebGLRenderingContext,
          antialias: false,
          alpha: false,
        });
      }

      rendererRef.current = renderer;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.setClearColor(0x111714, 1);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 30);

      // Bright neutral porcelain studio lighting so white & crimson anatomy pops crisply
      const hemi = new THREE.HemisphereLight('#FFFFFF', '#262A28', 0.85);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#FFFFFF', 1.55);
      keyLight.position.set(2.1, 3.6, 2.7);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight('#DCE6EC', 0.68);
      fillLight.position.set(-2.6, 1.4, 2.2);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight('#F0F5F2', 0.72);
      rimLight.position.set(-1.4, 2.4, -3.0);
      scene.add(rimLight);

      // Paint studio dark frame immediately while GLB parses cleanly
      renderer.render(scene, camera);
      if (typeof gl.endFrameEXP === 'function') {
        gl.endFrameEXP();
      }

      const rig = await buildAnatomicalRig(scene);
      if (unmountedRef.current) {
        rig.dispose();
        renderer.dispose();
        return;
      }

      rig.updateMuscleHighlights(primarySetRef.current, secondarySetRef.current);
      rigRef.current = rig;
      setIsModelReady(true);

      const startMs = Date.now();

      const aspect = width / height;
      const portraitZoomOut =
        aspect < 1 ? Math.min(1.22, Math.max(1.0, 0.94 + (1 - aspect) * 0.45)) : 1.0;

      const animate = () => {
        if (unmountedRef.current) return;
        try {
          rafRef.current = requestAnimationFrame(animate);
          const elapsedSec = (Date.now() - startMs) / 1000;

          currentAzimuthRef.current += (targetAzimuthRef.current - currentAzimuthRef.current) * 0.14;
          currentPolarRef.current += (targetPolarRef.current - currentPolarRef.current) * 0.14;
          currentDistanceRef.current += (targetDistanceRef.current - currentDistanceRef.current) * 0.12;
          currentFocusRef.current.lerp(targetFocusRef.current, 0.12);

          const effectiveDist = currentDistanceRef.current * portraitZoomOut;
          const sinP = Math.sin(currentPolarRef.current);
          const camX =
            currentFocusRef.current.x +
            effectiveDist * sinP * Math.sin(currentAzimuthRef.current);
          const camY =
            currentFocusRef.current.y +
            effectiveDist * Math.cos(currentPolarRef.current);
          const camZ =
            currentFocusRef.current.z +
            effectiveDist * sinP * Math.cos(currentAzimuthRef.current);

          camera.position.set(camX, camY, camZ);
          camera.lookAt(currentFocusRef.current);

          evaluateExerciseAnimation(rig, exerciseKeyRef.current, elapsedSec, isPlayingRef.current);

          renderer.render(scene, camera);
          if (typeof gl.endFrameEXP === 'function') {
            gl.endFrameEXP();
          }
        } catch (frameErr) {
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          const msg = frameErr instanceof Error ? frameErr.message : String(frameErr);
          console.warn('[MuscleAnatomy3DStage] WebGL frame error:', msg);
          if (!unmountedRef.current) {
            setGlError(msg || 'WebGL render failed');
          }
        }
      };

      animate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[MuscleAnatomy3DStage] WebGL init error:', msg);
      if (!unmountedRef.current) {
        setGlError(msg || 'WebGL init failed');
      }
    }
  };

  if (glError) {
    return (
      <View style={styles.fallbackBox}>
        <MuscleAnatomy3D
          primaryMuscles={primaryMuscles}
          secondaryMuscles={secondaryMuscles}
          height={210}
          mode="dual"
        />
        <Text style={styles.glErrorBanner} numberOfLines={2}>
          3D Fallback: {glError}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={styles.stageWrap}
      onLayout={handleStageLayout}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={handleResponderGrant}
      onResponderMove={handleResponderMove}
    >
      {stageSize.width > 10 && stageSize.height > 10 ? (
        <GLView
          style={{ width: stageSize.width, height: stageSize.height }}
          onContextCreate={handleContextCreate}
        />
      ) : null}

      {!isModelReady ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color="#4AB87A" />
          <Text style={styles.loadingText}>Loading 3D Anatomy…</Text>
        </View>
      ) : null}

      <View style={styles.hintPillWrap} pointerEvents="none">
        <View style={styles.hintPill}>
          <Text style={styles.hintText}>360° 3D</Text>
        </View>
      </View>

      {userRotated ? (
        <View style={styles.resetCornerWrap}>
          <GlassButton
            size="xs"
            height={34}
            borderRadius={17}
            titleColor="#FFFFFF"
            onPress={handleResetView}
            icon={<RotateCcw size={13} color="#FFFDF9" />}
            containerStyle={{ width: 34, paddingHorizontal: 0 }}
          />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  stageWrap: {
    flex: 1,
    width: '100%',
    minHeight: 280,
    position: 'relative',
    backgroundColor: '#111714',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(17, 23, 20, 0.65)',
  },
  loadingText: {
    color: 'rgba(244, 242, 236, 0.78)',
    fontSize: 12,
    fontWeight: '600',
  },
  fallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  glErrorBanner: {
    color: '#F2A39E',
    fontSize: 10,
    textAlign: 'center',
  },
  hintPillWrap: {
    position: 'absolute',
    top: 10,
    left: 12,
  },
  hintPill: {
    backgroundColor: 'rgba(17, 22, 19, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  hintText: {
    color: 'rgba(244, 242, 236, 0.75)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  resetCornerWrap: {
    position: 'absolute',
    bottom: 12,
    right: 12,
  },
});

export default MuscleAnatomy3DStage;
