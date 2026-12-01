/**
 * Root dell'applicazione PianteStudio.
 * Collega:
 * - HeaderWizard (navigazione 4 step, Undo/Redo, JSON import/export, tema)
 * - LeftToolbar (strumenti contestuali per ogni step)
 * - FloorplanCanvas (Konva 2D per Step 0, 1, 2) e Scene3D (Three.js/R3F per Step 3)
 * - RightPropertiesPanel (proprietà contestuali, catalogo JSON, luci/materiali/export 3D)
 */
import React, { useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { HeaderWizard } from './components/HeaderWizard';
import { LevelBar } from './components/LevelBar';
import { LeftToolbar } from './components/LeftToolbar';
import { RightPropertiesPanel } from './components/RightPropertiesPanel';
import { Toast } from './components/Toast';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SaveProjectModal } from './components/SaveProjectModal';
import { NewProjectModal } from './components/NewProjectModal';
import { FloorplanCropModal } from './components/FloorplanCropModal';
import { AiPhotoRenderModal } from './components/AiPhotoRenderModal';
import { PathTracerRenderModal } from './components/PathTracerRenderModal';
import { MepEstimatorView, type MepTabId } from './components/MepEstimatorView';
import { FloorplanCanvas } from './editor2d/FloorplanCanvas';
import { Scene3D, type Scene3DHandle } from './viewer3d/Scene3D';
import { useProjectStore } from './store/useProjectStore';
import { generateSampleFloorplanImage } from './utils/sampleFloorplan';

export const App: React.FC = () => {
  const {
    theme,
    step,
    undo,
    redo,
    setActiveTool,
    rotateSelectedFurniture,
    copySelectedFurniture,
    pasteFurniture,
    deleteSelectedFurniture,
    selectedWallId,
    deleteWall,
    selectedOpeningId,
    deleteOpening,
    duplicateOpening,
    selectedSkylightId,
    deleteSkylight,
    clearSelection,
    showShortcutsModal,
    setShowShortcutsModal,
    setShowSaveProjectModal,
    showCropModal,
    setShowCropModal,
    project,
    setFloorplan,
    applyCroppedFloorplan,
    showToast,
  } = useProjectStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scene3DRef = useRef<Scene3DHandle>(null);
  const [aiSourceRenderUrl, setAiSourceRenderUrl] = useState<string | null>(null);
  const [pathTracerSource, setPathTracerSource] = useState<{
    group: THREE.Group;
    camera: THREE.Camera;
  } | null>(null);
  const [mepTab, setMepTab] = useState<MepTabId>('all');

  // Sincronizza classe 'dark' sull'elemento <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Sincronizza titolo scheda browser con nome progetto
  useEffect(() => {
    const title = project.name.trim() || 'Nuovo Progetto';
    document.title = `${title} — PianteStudio`;
  }, [project.name]);

  // Scorciatoie da tastiera globali
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setShowSaveProjectModal(true);
        return;
      }

      const target = e.target as HTMLElement | null;
      const inputType =
        target && target.tagName === 'INPUT'
          ? ((target as HTMLInputElement).type || 'text').toLowerCase()
          : '';
      const isTextEditingInput = Boolean(
        target &&
          (target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            (target.tagName === 'INPUT' &&
              !['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file'].includes(
                inputType
              )))
      );

      // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z funzionano OVUNQUE (anche dopo slider, checkbox, colori o select),
      // tranne mentre si digita dentro un campo di testo vero e proprio
      if (!isTextEditingInput) {
        if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if (
          (mod && e.key.toLowerCase() === 'y') ||
          (mod && e.shiftKey && e.key.toLowerCase() === 'z')
        ) {
          e.preventDefault();
          redo();
          return;
        }
      }

      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal(!showShortcutsModal);
        return;
      }
      if (e.key === 'Escape') {
        clearSelection();
        if (showShortcutsModal) setShowShortcutsModal(false);
        return;
      }

      if (step < 4) {
        if (!mod && e.key.toLowerCase() === 'v') {
          setActiveTool('select');
          return;
        }
        if (!mod && e.key.toLowerCase() === 'h') {
          setActiveTool('pan');
          return;
        }
        if (step === 0 && !mod && e.key.toLowerCase() === 'c') {
          setActiveTool('calibrate');
          return;
        }
        if (step === 0 && !mod && e.key.toLowerCase() === 'w') {
          setActiveTool('wall');
          return;
        }
        if (step === 0 && !mod && e.key.toLowerCase() === 'd') {
          setActiveTool('demolish');
          return;
        }
      }

      if (step === 1 && mod && e.key.toLowerCase() === 'd' && selectedOpeningId) {
        e.preventDefault();
        duplicateOpening(selectedOpeningId);
        return;
      }

      if (step === 3) {
        if (!mod && e.key.toLowerCase() === 'r') {
          e.preventDefault();
          rotateSelectedFurniture(e.shiftKey ? -15 : 15);
          return;
        }
        if (mod && e.key.toLowerCase() === 'c') {
          e.preventDefault();
          copySelectedFurniture();
          return;
        }
        if (mod && e.key.toLowerCase() === 'v') {
          e.preventDefault();
          pasteFurniture();
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedSkylightId) {
          e.preventDefault();
          deleteSkylight(selectedSkylightId);
        } else if (step === 0 && selectedWallId) {
          e.preventDefault();
          deleteWall(selectedWallId);
        } else if (step === 1 && selectedOpeningId) {
          e.preventDefault();
          deleteOpening(selectedOpeningId);
        } else if (step === 3) {
          e.preventDefault();
          deleteSelectedFurniture();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    step,
    undo,
    redo,
    setActiveTool,
    rotateSelectedFurniture,
    copySelectedFurniture,
    pasteFurniture,
    deleteSelectedFurniture,
    selectedWallId,
    deleteWall,
    selectedOpeningId,
    deleteOpening,
    duplicateOpening,
    selectedSkylightId,
    deleteSkylight,
    clearSelection,
    showShortcutsModal,
    setShowShortcutsModal,
    setShowSaveProjectModal,
  ]);

  const handleLoadSampleFloorplan = () => {
    const sample = generateSampleFloorplanImage();
    setFloorplan(sample);
  };

  const handleTriggerUploadFloorplan = () => {
    fileInputRef.current?.click();
  };

  const handleExportPng = () => {
    scene3DRef.current?.exportPng();
  };

  const handleExportGlb = async () => {
    try {
      await scene3DRef.current?.exportGlb();
    } catch {
      showToast('Errore durante l’esportazione del modello 3D (.glb)', 'error');
    }
  };

  const handleOpenAiPhotoModal = () => {
    const dataUrl = scene3DRef.current?.captureDataUrl();
    if (!dataUrl) {
      showToast('Attendi il caricamento della scena 3D prima di generare la foto AI', 'warning');
      return;
    }
    setAiSourceRenderUrl(dataUrl);
  };

  const handleOpenPathTracerModal = () => {
    const src = scene3DRef.current?.getPathTracerSource();
    if (!src) {
      showToast('Attendi il caricamento della scena 3D prima di avviare il Render HD', 'warning');
      return;
    }
    setPathTracerSource(src);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      <HeaderWizard />
      <LevelBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftToolbar
          onTriggerUploadFloorplan={handleTriggerUploadFloorplan}
          mepTab={mepTab}
          onChangeMepTab={setMepTab}
        />

        <main className="flex-1 relative min-w-0 min-h-0 flex">
          {step < 4 ? (
            <FloorplanCanvas
              onLoadSampleFloorplan={handleLoadSampleFloorplan}
              externalFileInputRef={fileInputRef}
            />
          ) : step === 4 ? (
            <Scene3D ref={scene3DRef} paused={Boolean(pathTracerSource)} />
          ) : (
            <MepEstimatorView activeTab={mepTab} onChangeTab={setMepTab} />
          )}
        </main>

        {step < 5 && (
          <RightPropertiesPanel
            onTriggerUploadFloorplan={handleTriggerUploadFloorplan}
            onLoadSampleFloorplan={handleLoadSampleFloorplan}
            onExportPng={handleExportPng}
            onExportGlb={handleExportGlb}
            onOpenAiPhotoModal={handleOpenAiPhotoModal}
            onOpenPathTracerModal={handleOpenPathTracerModal}
          />
        )}
      </div>

      <Toast />
      <ShortcutsModal />
      <SaveProjectModal />
      <NewProjectModal />
      {showCropModal && project.floorplan && (
        <FloorplanCropModal
          floorplan={project.floorplan}
          onCancel={() => setShowCropModal(false)}
          onApply={(cropped, meta) => applyCroppedFloorplan(cropped, meta)}
        />
      )}
      {aiSourceRenderUrl && (
        <AiPhotoRenderModal
          sourceRenderDataUrl={aiSourceRenderUrl}
          onClose={() => setAiSourceRenderUrl(null)}
        />
      )}
      {pathTracerSource && (
        <PathTracerRenderModal
          sourceGroup={pathTracerSource.group}
          sourceCamera={pathTracerSource.camera}
          onClose={() => setPathTracerSource(null)}
          onSendToAiPhoto={(dataUrl) => {
            setPathTracerSource(null);
            setAiSourceRenderUrl(dataUrl);
          }}
        />
      )}
    </div>
  );
};

export default App;
