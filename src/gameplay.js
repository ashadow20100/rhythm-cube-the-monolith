// Gameplay adapted from ashadow20100's EdenSpark project.
import { PI, sin, cos, abs, min, max, floor, round, sqrt, exp, int, float, clamp, saturate, smoothstep, float3, float4, int2, quat4, copyValue, add, sub, mul, lerp, length, normalize, range, typedArray, resize, clear, push, random_range, deadNode, virtualCamera, cubes, create_cube, remove_node, set_position, set_scale, set_light_color, set_light_direction, set_3d_camera_fov_degrees, set_3d_camera_look, hostKeys, get_time, get_delta_time, UIManager, AudioManager } from './host.js';
// game_core.das
const UIAction = { 'None': 0, 'StartGame': 1, 'Resume': 2, 'Restart': 3, 'Quit': 4, 'Continue': 5, 'MusicVolUp': 6, 'MusicVolDown': 7, 'SfxVolUp': 8, 'SfxVolDown': 9, 'OpenSettings': 10, 'CloseSettings': 11, 'RetryAct': 12, 'ToggleMusicMode': 13 };
let ui_pendingAction = copyValue(UIAction.None);
const GameState = { 'Menu': 0, 'Playing': 1, 'Paused': 2, 'Transition': 3, 'Stats': 4, 'GameOver': 5, 'Victory': 6 };
const CellType = { 'Floor': 0, 'Wall': 1, 'DangerZone': 2, 'Void': 3 };
const TransitionPreset = { 'Auto': 0, 'Fold_Up': 1, 'Sink_Down': 2, 'Spiral_Inward': 3, 'Shatter_Outward': 4 };
class EnvironmentSettings {
    lightColor = mul(float3(1.0, 0.95, 0.9), 1.2);
    lightDirection = float3(-0.2, -1.0, 0.7);
    cameraFov = 40.0;
    cameraDistance = 16.0;
    cameraHeight = 13.0;
    cameraLookAt = float3(0.0, -3.0, 0.0);
    cameraUp = float3(0.0, 1.0, 0.0);
    cameraRotSpeed = 0.0;
    cameraRotSwing = 0.0;
    cameraYaw = 0.0;
}
class TransitionStyle {
    preset = TransitionPreset.Fold_Up;
    minWidth = 0.6;
    departLift = 2.0;
    departShrink = 0.55;
    departSpinFreq = 1.4;
    departSpinSpeed = 4.0;
    departHeight = 2.1;
    departColor = float4(1.2, 1.4, 1.8, 1.0);
    arrivalLift = 2.0;
    arrivalWaveFreq = 1.2;
    arrivalWaveSpeed = 3.0;
    arrivalWaveAmp = 1.2;
    arrivalHeight = 1.8;
    arrivalColor = float4(1.1, 1.4, 1.8, 1.0);
    cameraArcDistance = 0.0;
    cameraArcHeight = 1.1;
    radialPushOut = 0.0;
    spiralOmega = 0.0;
    sinkDepth = 0.0;
}
class GridCell {
    lastStrike = -100000;
    nodeId = deadNode;
    cellType = 0;
    currentPos = float3();
    targetPos = float3();
    currentScale = float3();
    targetScale = float3();
    currentColor = float4();
    targetColor = float4();
}
class GridManager {
    cells = typedArray(() => new GridCell());

    gridSize = 0;
    stepSize = 0;
    groundNode = deadNode;
    groundColor = float4();
    damageFlashUntil = -1.0;
    damageFlashColor = float4(1.6, 1.4, 0.6, 1.0);
    destroy_grid() {
        for (let cell of this.cells) {
            remove_node(cell.nodeId);
        }
        clear(this.cells);
        if (this.groundNode.isAlive) {
            remove_node(this.groundNode);
        }
    }
    init_grid(size, step) {
        this.gridSize = size;
        this.stepSize = step;
        let half = float(size) * 0.5;
        resize(this.cells, size * size);

        this.groundColor = float4(0.15, 0.15, 0.15, 1.0);
        this.groundNode = create_cube(float3(0.0, -1.0, 0.0), float3(400.0, 2.0, 400.0));
        this.groundNode.Mesh.color = copyValue(this.groundColor);
        let i = 0;
        for (let ix of range(size)) {
            for (let iz of range(size)) {
                let x = (float(ix) - half) * step;
                let z = (float(iz) - half) * step;
                let pos = float3(x, 0.0, z);
                let node = create_cube(pos, float3(0.95, 0.6, 0.95));
                this.cells[i].nodeId = copyValue(node);
                this.cells[i].cellType = copyValue(CellType.Floor);
                this.cells[i].currentPos = copyValue(pos);
                this.cells[i].targetPos = copyValue(pos);
                let scale = float3(0.95, 0.6, 0.95);
                this.cells[i].currentScale = copyValue(scale);
                this.cells[i].targetScale = copyValue(scale);
                let col = float4(0.15, 0.15, 0.15, 1.0);
                this.cells[i].currentColor = copyValue(col);
                this.cells[i].targetColor = copyValue(col);
                this.cells[i].nodeId.Mesh.color = copyValue(col);

                this.cells[i].lastStrike = -100000;
                i++;
            }
        }
    }
    set_ground_color(color) {
        this.groundColor = copyValue(color);
        this.groundNode.Mesh.color = copyValue(color);
    }
    trigger_ground_damage_flash(audioTime, color) {
        this.damageFlashColor = copyValue(color);
        this.damageFlashUntil = audioTime + 0.35;
    }
    current_ground_overlay(audioTime) {
        let c = float4(0.0, 0.0, 0.0, 0.0);
        if (audioTime < this.damageFlashUntil) {
            let remain = this.damageFlashUntil - audioTime;
            let t = saturate(remain / 0.35);
            c = float4(this.damageFlashColor.x, this.damageFlashColor.y, this.damageFlashColor.z, t);
        }
        return c;
    }
    modify_cell(x, z, newType, posOffset, newTargetColor) {
        if (x >= 0 && x < this.gridSize && z >= 0 && z < this.gridSize) {
            let idx = x * this.gridSize + z;
            let half = float(this.gridSize) * 0.5;
            let basePos = float3((float(x) - half) * this.stepSize, 0.0, (float(z) - half) * this.stepSize);
            this.cells[idx].cellType = copyValue(newType);
            this.cells[idx].targetPos = add(basePos, posOffset);
            this.cells[idx].targetColor = copyValue(newTargetColor);
            this.cells[idx].targetScale = float3(0.95, 0.6, 0.95);
        }
    }
    is_hole(x, z) { return !walkable(x, z); }
    reset_grid_state(baseColor) {
        this.damageFlashUntil = -1.0;
        let half = float(this.gridSize) * 0.5;
        let i = 0;
        for (let ix of range(this.gridSize)) {
            for (let iz of range(this.gridSize)) {
                let x = (float(ix) - half) * this.stepSize;
                let z = (float(iz) - half) * this.stepSize;

                this.cells[i].cellType = copyValue(CellType.Floor);
                this.cells[i].targetPos = float3(x, 0.0, z);
                this.cells[i].targetScale = float3(0.95, 0.6, 0.95);
                this.cells[i].targetColor = copyValue(baseColor);
                this.cells[i].lastStrike = -100000;
                this.cells[i].nodeId.localRotation = quat4(float3(0.0, 0.0, 0.0));
                i++;
            }
        }
        this.set_ground_color(baseColor);
    }
    update_visuals(dt) {
        const blend = 1 - exp(-10 * dt);
        for (const cell of this.cells) {
            cell.currentPos = lerp(cell.currentPos,cell.targetPos,blend);
            cell.currentScale = lerp(cell.currentScale,cell.targetScale,blend);
            cell.currentColor = lerp(cell.currentColor,cell.targetColor,blend);
            set_position(cell.nodeId,cell.currentPos);
            set_scale(cell.nodeId,cell.currentScale);
            cell.nodeId.Mesh.color = cell.currentColor;
        }
    }
}
const HIT_WINDOW_PRE = .17, HIT_WINDOW_POST = .30;
class RhythmDirector {
    beats = typedArray(() => 0);
    currentBeatIndex = 0;
    lastConsumedBeat = -1;
    init_beats(beat_array) {
        this.beats = copyValue(beat_array);
        this.currentBeatIndex = 0;
        this.lastConsumedBeat = -1;
    }
    reset() {
        this.currentBeatIndex = 0;
        this.lastConsumedBeat = -1;
    }
    seek_to_time(t) {
        let lo = 0, hi = this.beats.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this.beats[mid] < t) lo = mid + 1;
            else hi = mid;
        }
        this.currentBeatIndex = lo;
        this.lastConsumedBeat = lo - 1;
    }
    beat_progress(t) {
        if (!this.beats.length) return 0;
        const prev = this.beats[this.currentBeatIndex - 1] ?? audio.musicLoopStart;
        const next = this.beats[this.currentBeatIndex] ?? audio.musicLength;
        return saturate((t - prev) / Math.max(.001, next - prev));
    }
    check_beat(audioTime) {
        if (this.currentBeatIndex >= length(this.beats)) {
            return false;
        }
        if (audioTime >= this.beats[this.currentBeatIndex]) {
            this.currentBeatIndex++;
            return true;
        }
        return false;
    }
    get_beat_highlight(audioTime) {
        if (this.currentBeatIndex >= length(this.beats)) {
            const last = this.beats[this.beats.length - 1];
            return last === undefined ? 0 : saturate(1 - abs(audioTime - last) / .15);
        }
        let nextBeat = this.beats[this.currentBeatIndex];
        let prevBeat = -Infinity;
        if (this.currentBeatIndex > 0) {
            prevBeat = this.beats[this.currentBeatIndex - 1];
        }
        let distToNext = abs(sub(nextBeat, audioTime));
        let distToPrev = abs(audioTime - prevBeat);
        let closestDist = min(distToNext, distToPrev);
        let flashWindow = 0.15;
        if (closestDist < flashWindow) {
            return 1.0 - (closestDist / flashWindow);
        }
        return 0.0;
    }
    hit_index(time) {
        let best = -1, distance = Infinity;
        for (const i of [this.currentBeatIndex - 1, this.currentBeatIndex]) {
            if (i < 0 || i >= this.beats.length) continue;
            const delta = time - this.beats[i];
            if (delta >= -HIT_WINDOW_PRE - 1e-10 && delta <= HIT_WINDOW_POST + 1e-10 && abs(delta) < distance) {
                best = i;
                distance = abs(delta);
            }
        }
        return best;
    }
    is_valid_hit(time) { return this.hit_index(time) >= 0; }
    consume_hit(time) {
        const i = this.hit_index(time);
        if (i <= this.lastConsumedBeat) return false;
        this.lastConsumedBeat = i;
        return true;
    }
}
function make_transition_style(preset) {
    let style = new TransitionStyle();
    if (preset == TransitionPreset.Sink_Down) {
        style.preset = copyValue(TransitionPreset.Sink_Down);
        style.departLift = 0.0;
        style.departShrink = 0.0;
        style.departSpinFreq = 0.0;
        style.departSpinSpeed = 0.0;
        style.departHeight = 0.05;
        style.sinkDepth = -3.0;
        style.spiralOmega = 0.0;
        style.radialPushOut = 0.0;
        style.arrivalWaveAmp = 1.6;
        style.cameraArcHeight = 0.6;
    }
    else if (preset == TransitionPreset.Spiral_Inward) {
        style.preset = copyValue(TransitionPreset.Spiral_Inward);
        style.departLift = 1.6;
        style.departShrink = 0.7;
        style.departSpinFreq = 0.0;
        style.departSpinSpeed = 6.0;
        style.departHeight = 1.4;
        style.sinkDepth = 0.0;
        style.spiralOmega = 5.0;
        style.radialPushOut = -0.4;
        style.arrivalWaveAmp = 1.0;
        style.cameraArcHeight = 1.2;
    }
    else if (preset == TransitionPreset.Shatter_Outward) {
        style.preset = copyValue(TransitionPreset.Shatter_Outward);
        style.departLift = 1.4;
        style.departShrink = -0.6;
        style.departSpinFreq = 1.8;
        style.departSpinSpeed = 5.0;
        style.departHeight = 1.6;
        style.sinkDepth = 0.0;
        style.spiralOmega = 0.0;
        style.radialPushOut = 1.5;
        style.arrivalWaveAmp = 1.4;
        style.cameraArcHeight = 0.9;
    }
    return style;
}
// music_beats.das
function make_animus_beats() {
    let beatsMap = [
        ...Array.from({ length: 32 }, (_, i) => round((.713 + i * .4987) * 1000) / 1000),
        16.672, 17.160, 17.670, 18.158, 18.669, 19.156, 19.667, 20.178, 20.666, 21.153,
        21.664, 22.175, 22.686, 23.174, 23.684, 24.172, 24.683, 25.170, 25.658, 26.169,
        26.680, 27.167, 27.678, 28.166, 28.677, 29.164, 29.675, 30.163, 30.674, 31.161,
        31.672, 32.160, 32.670, 33.158, 33.669, 34.157, 34.667, 35.178, 35.666, 36.177,
        36.664, 37.175, 37.663, 38.150, 38.568, 39.056, 39.544, 40.054, 40.542, 41.030,
        41.540, 42.028, 42.539, 43.027, 43.537, 44.048, 44.536, 45.023, 45.534, 46.045,
        46.533, 47.020, 47.531, 48.042, 48.530, 49.041, 49.528, 50.039, 50.527, 51.037,
        51.525, 52.036, 52.524, 53.034, 53.545, 54.033, 54.544, 55.031, 55.542, 56.053,
        56.541, 57.051, 57.539, 58.050, 58.538, 59.048, 59.536, 60.047, 60.534, 61.045,
        61.533, 62.044, 62.531, 63.042, 63.530, 64.041, 64.528, 65.039, 65.527, 66.038,
        66.548, 67.036, 67.547, 68.034, 68.545, 69.033, 69.544, 70.031, 70.542, 71.030,
        71.541
    ];
    return beatsMap;
}
function make_chrome_beats() {
    let beatsMap = [
        0.766, 1.254, 1.741, 2.229, 2.717, 3.204, 3.692, 4.180, 4.644, 5.132,
        5.619, 6.107, 6.594, 7.082, 7.546, 8.034, 8.522, 9.009, 9.497, 9.985,
        10.449, 10.937, 11.424, 11.912, 12.399, 12.887, 13.375, 13.839, 14.327, 14.814,
        15.302, 15.790, 16.254, 16.742, 17.229, 17.717, 18.204, 18.692, 19.180, 19.644,
        20.132, 20.619, 21.107, 21.595, 22.082, 22.570, 23.034, 23.522, 24.009, 24.497,
        24.985, 25.472, 25.937, 26.424, 26.912, 27.400, 27.887, 28.375, 28.862, 29.350,
        29.838, 30.325, 30.790, 31.277, 31.742, 32.229, 32.717, 33.181, 33.669, 34.157,
        34.644, 35.132, 35.619, 36.084, 36.571, 37.059, 37.547, 38.034, 38.522, 38.986,
        39.474, 39.962, 40.449, 40.937, 41.424, 41.912, 42.376, 42.864, 43.352, 43.839,
        44.327, 44.815, 45.279, 45.767, 46.254, 46.742, 47.229, 47.717, 48.205, 48.669,
        49.157, 49.644, 50.132, 50.620, 51.107, 51.572, 52.059, 52.547, 53.034, 53.522,
        54.010, 54.497, 54.962, 55.449, 55.937, 56.424, 56.912, 57.400, 57.864, 58.352,
        58.839, 59.327, 59.815, 60.302, 60.790, 61.254, 61.742, 62.229, 62.717, 63.205,
        63.692, 64.157, 64.644, 65.132, 65.620, 66.107, 66.595, 67.059, 67.547, 68.034,
        68.522, 69.010, 69.497, 69.985, 70.449, 70.937, 71.425, 71.912, 72.377, 72.864,
        73.352, 73.839, 74.327, 74.815, 75.302, 75.790, 76.254, 76.742, 77.230, 77.717,
        78.205, 78.692, 79.157, 79.644, 80.132, 80.620, 81.107, 81.595, 82.059, 82.547,
        83.035, 83.522, 84.010, 84.497, 84.985, 85.449, 85.937, 86.425, 86.912, 87.400,
        87.888, 88.375, 88.840, 89.327, 89.815, 90.302, 90.790, 91.278, 91.742, 92.230,
        92.717, 93.205, 93.693, 94.180, 94.645, 95.132, 95.620, 96.107, 96.595, 97.083,
        97.570, 98.035, 98.522, 99.010, 99.498, 99.985, 100.473, 100.937, 101.425, 101.912,
        102.400, 102.888, 103.352, 103.840, 104.327, 104.815, 105.302, 105.790, 106.278, 106.765,
        107.253, 107.741, 108.205, 108.693, 109.180, 109.645, 110.132, 110.620, 111.107, 111.595,
        112.060, 112.547, 113.035, 113.522, 114.010, 114.498, 114.962, 115.450, 115.937, 116.425,
        116.912, 117.400, 117.864, 118.352, 118.840, 119.327, 119.815, 120.303, 120.790, 121.255,
        121.742, 122.230, 122.717, 123.205, 123.693, 124.180, 124.645, 125.132, 125.620, 126.108,
        126.572, 127.060, 127.547, 128.035, 128.522, 129.010, 129.498, 129.962, 130.450, 130.937,
        131.425, 131.913, 132.400, 132.888, 133.352, 133.840, 134.327, 134.815, 135.303, 135.767,
        136.255, 136.742, 137.230, 137.718
    ];
    // Continue the pulse through the 144s loop, including late Spiral entries.
    const firstPickup = beatsMap[0] + beatsMap.length * 60/124;
    for (let t = firstPickup; t < 144; t += 60/124) beatsMap.push(t);
    return beatsMap;
}
function make_end_beats() {
    let beatsMap = [
        0.070, 0.557, 1.045, 1.533, 1.997, 2.485, 2.972, 3.460, 3.947, 4.412,
        4.899, 5.387, 5.875, 6.362, 6.850, 7.338, 7.802, 8.290, 8.777, 9.265,
        9.752, 10.217, 10.704, 11.192, 11.680, 12.167, 12.655, 13.142, 13.607, 14.071,
        14.582, 15.070, 15.534, 16.022, 16.509, 16.997, 17.485, 17.949, 18.437, 18.924,
        19.412, 19.900, 20.387, 20.852, 21.339, 21.827, 22.314, 22.802, 23.290, 23.754,
        24.242, 24.729, 25.217, 25.704, 26.192, 26.657, 27.144, 27.632, 28.119, 28.607,
        29.095, 29.559, 30.047, 30.534, 31.022, 31.509, 31.997, 32.485, 32.972, 33.460,
        33.924, 34.412, 34.900, 35.387, 35.875, 36.362, 36.827, 37.314, 37.802, 38.290,
        38.777, 39.242, 39.729, 40.217, 40.705, 41.192, 41.680, 42.167, 42.655, 43.119,
        43.607, 44.095, 44.582, 45.070, 45.558, 46.045, 46.510, 46.997, 47.485, 47.972,
        48.460, 48.924, 49.412, 49.900, 50.387, 50.875, 51.363, 51.850, 52.338, 52.802,
        53.290, 53.777, 54.265, 54.753, 55.240, 55.705, 56.192, 56.680, 57.144, 57.632,
        58.120, 58.607, 59.095, 59.582, 60.070, 60.558, 61.045, 61.510, 61.997, 62.485,
        62.973, 63.460, 63.948, 64.412, 64.900, 65.387, 65.875, 66.363, 66.850, 67.338,
        67.802, 68.290, 68.778, 69.265, 69.753, 70.217, 70.705, 71.192, 71.680, 72.168,
        72.632, 73.120, 73.607, 74.095, 74.582, 75.070, 75.558, 76.022, 76.510, 76.997,
        77.485, 77.973, 78.460, 78.925, 79.412, 79.900, 80.387, 80.875, 81.363, 81.827,
        82.315, 82.802, 83.290, 83.778, 84.265, 84.730, 85.217, 85.705, 86.192, 86.680,
        87.168, 87.632, 88.120, 88.607, 89.095, 89.583, 90.070, 90.535, 91.022, 91.510,
        91.997, 92.485, 92.973, 93.437, 93.925, 94.412, 94.900, 95.388, 95.875, 96.340,
        96.827, 97.315, 97.802, 98.290, 98.778, 99.265, 99.730, 100.217, 100.705, 101.193,
        101.680, 102.145, 102.632, 103.120, 103.607, 104.095, 104.583, 105.070, 105.558, 106.022,
        106.510, 106.998, 107.485, 107.973, 108.460, 108.948, 109.436, 109.923, 110.411, 110.875,
        111.363, 111.851, 112.338, 112.826, 113.313, 113.778, 114.265, 114.730, 115.217, 115.705,
        116.193, 116.680, 117.168, 117.632, 118.120, 118.608, 119.095, 119.583, 120.070, 120.558,
        121.022, 121.510, 121.998, 122.485, 122.973, 123.437, 123.925, 124.413, 124.900, 125.388,
        125.875, 126.340, 126.827, 127.315, 127.803, 128.290, 128.778, 129.265, 129.753, 130.218,
        130.705, 131.193, 131.680, 132.168, 132.632, 133.120, 133.608, 134.095, 134.583, 135.070,
        135.558, 136.022, 136.510, 136.998, 137.485, 137.973, 138.461, 138.925, 139.413, 139.900,
        140.388, 140.875, 141.363, 141.827, 142.315, 142.803, 143.290, 143.778, 144.266, 144.730,
        145.543, 145.961, 146.425, 146.913, 147.400, 147.888, 148.376, 148.863, 149.351, 149.815,
        150.303, 150.790, 151.278, 151.766, 152.230, 152.718, 153.205, 153.693, 154.180, 154.668,
        155.156, 155.620, 156.108, 156.595, 157.083, 157.571, 158.058, 158.546, 159.103, 159.637,
        160.218, 160.705, 161.193, 161.681, 162.145, 162.633, 163.120, 163.608, 164.095, 164.583,
        165.071, 165.558, 166.023, 166.510, 166.998, 167.486, 167.950, 168.438, 168.925, 169.413,
        169.900, 170.388, 170.876, 171.363, 171.828, 172.315, 172.803, 173.291, 173.755, 174.243,
        174.730, 175.218
    ];
    return beatsMap;
}
function make_clockwork_beats() {
    let beatsMap = [
        0.070, 0.557, 1.068, 1.556, 2.067, 2.554, 3.065, 3.576, 4.063, 4.574,
        5.062, 5.573, 6.060, 6.571, 7.059, 7.546, 8.057, 8.568, 9.079, 9.567,
        10.077, 10.565, 11.076, 11.564, 12.074, 12.562, 13.073, 13.560, 14.048, 14.559,
        15.070, 15.581, 16.068, 16.579, 17.067, 17.601, 18.065, 18.599, 19.064, 19.574,
        20.062, 20.573, 21.060, 21.571, 22.059, 22.570, 23.057, 23.568, 24.056, 24.567,
        25.078, 25.588, 26.076, 26.564, 27.074, 27.585, 28.073, 28.584, 29.071, 29.582,
        30.070, 30.581, 31.068, 31.556, 32.044, 32.554, 33.065, 33.576, 34.064, 34.575,
        35.085, 35.573, 36.084, 36.571, 37.082, 37.570, 38.081, 38.568, 39.079, 39.567,
        40.078, 40.588, 41.076, 41.564, 42.075, 42.562, 43.073, 43.584, 44.071, 44.582,
        45.070, 45.558, 46.068, 46.579, 47.067, 47.578, 48.065, 48.576, 49.064, 49.575,
        50.062, 50.573, 51.084, 51.572, 52.082, 52.570, 53.081, 53.568, 54.079, 54.567,
        55.078, 55.565, 56.076, 56.564, 57.075, 57.562, 58.073, 58.561, 59.072, 59.559,
        60.070, 60.558, 61.068, 61.579, 62.067, 62.578, 63.065, 63.576, 64.064, 64.575,
        65.062, 65.573, 66.061, 66.572, 67.082, 67.570, 68.081, 68.569, 69.079, 69.567,
        70.078, 70.565, 71.076, 71.564, 72.075, 72.586, 73.073, 73.561, 74.072, 74.559,
        75.070, 75.581, 76.069, 76.579, 77.067, 77.555, 78.065, 78.576, 79.064, 79.575,
        80.086, 80.573, 81.084, 81.572, 82.059, 82.570, 83.081, 83.569, 84.079, 84.567,
        85.078, 85.566, 86.076, 86.564, 87.075, 87.586, 88.073, 88.561, 89.072, 89.559,
        90.070, 90.581, 91.069, 91.580, 92.067, 92.578, 93.066, 93.576, 94.087, 94.575,
        95.062, 95.573, 96.084, 96.595, 97.083, 97.593, 98.081, 98.569, 99.056, 99.567,
        100.055, 100.566, 101.076, 101.564, 102.075, 102.563, 103.073, 103.584, 104.072, 104.559,
        105.070, 105.558, 106.046, 106.580, 107.067, 107.578, 108.066, 108.577, 109.064, 109.552,
        110.063, 110.573, 111.061, 111.572, 112.060, 112.570, 113.058, 113.569, 114.056, 114.567,
        115.055, 115.566, 116.053, 116.564, 117.075, 117.563, 118.073, 118.584, 119.072, 119.583,
        120.070, 120.558, 121.069, 121.556, 122.067, 122.578, 123.066, 123.577, 124.064, 124.575,
        125.063, 125.574, 126.061, 126.572, 127.060, 127.570, 128.058, 128.569, 129.057, 129.567,
        130.055, 130.566, 131.077, 131.564, 132.075, 132.632, 133.074, 133.584, 134.072, 134.583,
        135.070, 135.558, 136.069, 136.580, 137.067, 137.555, 138.066, 138.577, 139.064, 139.575,
        140.063, 140.574, 141.061, 141.572, 142.060, 142.571, 143.058, 143.569, 144.057, 144.567,
        145.078, 145.566, 146.077, 146.564, 147.075, 147.563, 148.050, 148.561, 149.072, 149.560,
        150.047, 150.558, 151.069, 151.580, 152.067, 152.555, 153.066, 153.554, 154.064, 154.575,
        155.063, 155.574, 156.061, 156.572, 157.060, 157.571, 158.058, 158.569, 159.057, 159.591,
        160.055, 160.566, 161.077, 161.564, 162.075, 162.586, 163.074, 163.608, 164.072, 164.560,
        165.071, 165.558, 166.069, 166.580, 167.068, 167.578, 168.066, 168.577, 169.064, 169.575,
        170.063, 170.574, 171.061, 171.572, 172.060, 172.571, 173.058, 173.569, 174.057, 174.568,
        175.055, 175.566, 176.054, 176.565, 177.075, 177.563, 178.074, 178.585, 179.072, 179.583,
        180.071, 180.582, 181.069, 181.557, 182.068, 182.579, 183.066, 183.554, 184.065, 184.575,
        185.086, 185.574, 186.085, 186.572, 187.083, 187.571, 188.082, 188.592, 189.080, 189.568,
        190.079, 190.566, 191.077, 191.565, 192.052, 192.563, 193.074, 193.562, 194.072, 194.583,
        195.071, 195.582, 196.069, 196.557, 197.068, 197.555, 198.066, 198.577, 199.065, 199.576,
        200.063, 200.574, 201.062, 201.549, 202.060, 202.571, 203.082, 203.569, 204.080, 204.591,
        205.079, 205.566, 206.077, 206.565, 207.052, 207.563, 208.051, 208.562, 209.072, 209.560,
        210.071, 210.582, 211.069, 211.580, 212.068, 212.579, 213.066, 213.577, 214.065, 214.576,
        215.063, 215.551, 216.062, 216.573, 217.083, 217.571, 218.082, 218.569, 219.080, 219.568,
        220.079, 220.566, 221.077, 221.565, 222.076, 222.563, 223.074, 223.585, 224.073, 224.560,
        225.071, 225.582, 226.069, 226.580, 227.091, 227.579, 228.090, 228.577, 229.065, 229.552,
        230.063, 230.574, 231.062, 231.573, 232.060, 232.571, 233.082, 233.570, 234.057, 234.568,
        235.079, 235.566, 236.077, 236.565, 237.076, 237.563, 238.074, 238.585, 239.073, 239.583,
        240.071, 240.559, 241.070, 241.557, 242.068, 242.556, 243.066, 243.577, 244.065, 244.576,
        245.063, 245.574, 246.062, 246.573, 247.060, 247.571, 248.059, 248.570, 249.057, 249.568,
        250.056, 250.567, 251.054, 251.565, 252.076, 252.563, 253.074, 253.562, 254.050, 254.560,
        255.048, 255.559, 256.070, 256.557, 257.068, 257.579, 258.067, 258.577, 259.065, 259.576,
        260.063, 260.574, 261.062, 261.550, 262.060, 262.571, 263.059, 263.570, 264.057, 264.568,
        265.056, 265.567, 266.054, 266.565, 267.076, 267.587, 268.074, 268.562, 269.073, 269.560,
        270.071, 270.559, 271.070, 271.557, 272.068, 272.579, 273.067, 273.578, 274.065, 274.576,
        275.064, 275.574, 276.062, 276.573, 277.060, 277.571, 278.059, 278.570, 279.057, 279.568,
        280.056, 280.567, 281.054, 281.565, 282.053, 282.564, 283.051
    ];
    return beatsMap;
}
function make_animus2_beats() {
    let beatsMap = [
        0.464, 0.906, 1.347, 1.788, 2.229, 2.670, 3.111, 3.553, 3.994, 4.435,
        4.876, 5.317, 5.759, 6.223, 6.664, 7.082, 7.546, 7.988, 8.406, 8.847,
        9.311, 9.752, 10.194, 10.612, 11.053, 11.494, 11.935, 12.376, 12.817, 13.282,
        13.723, 14.141, 14.605, 15.047, 15.488, 15.906, 16.370, 16.811, 17.252, 17.670,
        18.112, 18.553, 18.994, 19.435, 19.876, 20.341, 20.782, 21.200, 21.664, 22.105,
        22.547, 22.988, 23.429, 23.870, 24.311, 24.752, 25.194, 25.635, 26.076, 26.517,
        26.958, 27.400, 27.841, 28.282, 28.723, 29.164, 29.605, 30.047, 30.488, 30.929,
        31.370, 31.811, 32.253, 32.694, 33.135, 33.576, 34.017, 34.458, 34.900, 35.341,
        35.782, 36.223, 36.664, 37.105, 37.547, 37.988, 38.429, 38.870, 39.311, 39.753,
        40.194, 40.635, 41.076, 41.517, 41.958, 42.400, 42.841, 43.282, 43.723, 44.164,
        44.606, 45.047, 45.488, 45.929, 46.370, 46.811, 47.253, 47.694, 48.135, 48.576,
        49.017, 49.459, 49.900, 50.341, 50.782, 51.223, 51.664, 52.106, 52.547, 52.988,
        53.429, 53.870, 54.311, 54.753, 55.194, 55.635, 56.076, 56.517, 56.959, 57.400,
        57.841, 58.282, 58.723, 59.164, 59.606, 60.047, 60.488, 60.929, 61.370, 61.812,
        62.253, 62.694, 63.135, 63.576, 64.017, 64.459, 64.900, 65.341, 65.782, 66.223,
        66.664, 67.106, 67.547, 67.988, 68.429, 68.870, 69.312, 69.753, 70.194, 70.635,
        71.076, 71.517, 71.959, 72.400, 72.841, 73.282, 73.723, 74.165, 74.606, 75.047,
        75.488, 75.929, 76.370, 76.812, 77.253, 77.694, 78.135, 78.576, 79.018, 79.459,
        79.900, 80.341, 80.782, 81.223, 81.665, 82.106, 82.547, 82.988, 83.429, 83.870,
        84.312, 84.753, 85.194, 85.635, 86.076, 86.518, 86.959, 87.400, 87.841, 88.282,
        88.723, 89.165, 89.606, 90.047, 90.488, 90.929, 91.371, 91.812, 92.253, 92.694,
        93.135, 93.576, 94.018, 94.459, 94.900, 95.341, 95.782, 96.200, 96.641, 97.083,
        97.524, 97.988, 98.429
    ];
    return beatsMap;
}
class LevelBase {
    decorations = null;
    playerGridX = 11;
    playerGridZ = 11;
    get_music_length() {
        return 138.0;
    }
    get_env_settings() {
        return new EnvironmentSettings();
    }
    get_transition_style() {
        return new TransitionStyle();
    }
    get_floor_color() {
        return float4(0.15, 0.15, 0.15, 1.0);
    }
    get_display_name() {
        return "";
    }
    get_display_subtitle() {
        return "";
    }
    get_boss_position() {
        return float3(0.0, 5.0, 0.0);
    }
    apply_boss_damage(amount) {
        return false;
    }
    get_boss_base() {
        return null;
    }
    setup_decorations(pool) {
        this.decorations = copyValue(pool);
    }
    get_beat_pulse_color(ix, iz, gridSize, stepSize, highlight, audioTime, playerX, playerZ) {
        let col = float4(0.0, 0.0, 0.0, 0.0);
        if (highlight > 0.0) {
            col = mul(float4(0.2, 0.4, 0.7, 1.0), highlight);
        }
        return col;
    }
    update_decorations(audioTime, vitality) {
    }
    is_complete() {
        return false;
    }
    cleanup() {
        let b = this.get_boss_base();
        if (b != null) {
            b.destroy_self();
        }
    }
    on_music_loop(arena) {
    }
    on_transition_update(phase, t, arena) {
    }
}
// level_scripts/level_menu.das
const MenuAction = { 'None': 0, 'Start': 1, 'MusicUp': 2, 'MusicDown': 3, 'SfxUp': 4, 'SfxDown': 5 };
class MenuButton {
    minX = 0;
    minZ = 0;
    maxX = 0;
    maxZ = 0;
    color = float4(0.5, 0.5, 0.5, 1.0);
    glowColor = float4(1.0, 1.0, 1.0, 1.0);
    action = MenuAction.None;
}
function make_button(centerX, centerZ, halfX, halfZ, color, glow, action) {
    let b = new MenuButton();
    b.minX = centerX - halfX;
    b.maxX = centerX + halfX;
    b.minZ = centerZ - halfZ;
    b.maxZ = centerZ + halfZ;
    b.color = copyValue(color);
    b.glowColor = copyValue(glow);
    b.action = copyValue(action);
    return b;
}
class Level_Menu extends LevelBase {
    buttons = typedArray(() => new MenuButton());
    cooldownUntil = -1.0;
    lastZoneId = -1;
    titleCells = typedArray(() => int2());
    startBorderCells = typedArray(() => int2());
    musicMinusLabel = typedArray(() => int2());
    musicPlusLabel = typedArray(() => int2());
    sfxMinusLabel = typedArray(() => int2());
    sfxPlusLabel = typedArray(() => int2());
    musicVolume = 1.0;
    sfxVolume = 1.0;
    get_music_path() {
        return "assets/main_menu.wav";
    }
    get_music_length() {
        return 159.2;
    }
    get_floor_color() {
        return float4(0.10, 0.11, 0.16, 1.0);
    }
    get_beats() {
        let empty = typedArray(() => 0);
        return empty;
    }
    get_env_settings() {
        let env = new EnvironmentSettings();
        env.lightColor = mul(float3(0.85, 0.90, 1.10), 1.10);
        env.lightDirection = float3(-0.2, -1.0, 0.6);
        env.cameraFov = 44.0;
        env.cameraDistance = 26.0;
        env.cameraHeight = 20.0;
        env.cameraLookAt = float3(0.0, -2.0, 0.0);
        env.cameraYaw = PI * 0.25;
        return env;
    }
    get_transition_style() {
        return make_transition_style(TransitionPreset.Fold_Up);
    }
    add_rect_outline(dst, cx, cz, hx, hz) {
        for (let x of range(cx - hx, cx + hx + 1)) {
            push(dst, int2(x, cz + hz + 1));
            push(dst, int2(x, cz - hz - 1));
        }
        for (let z of range(cz - hz - 1, cz + hz + 2)) {
            push(dst, int2(cx + hx + 1, z));
            push(dst, int2(cx - hx - 1, z));
        }
    }
    on_init(arena) {
        clear(this.buttons);
        push(this.buttons, make_button(11, 6, 2, 1, float4(0.05, 0.40, 0.10, 1.0), float4(0.40, 1.80, 0.50, 1.0), MenuAction.Start));
        push(this.buttons, make_button(3, 1, 0, 0, float4(0.05, 0.10, 0.40, 1.0), float4(0.40, 0.85, 1.80, 1.0), MenuAction.MusicDown));
        push(this.buttons, make_button(7, 1, 0, 0, float4(0.05, 0.10, 0.40, 1.0), float4(0.40, 0.85, 1.80, 1.0), MenuAction.MusicUp));
        push(this.buttons, make_button(14, 1, 0, 0, float4(0.40, 0.30, 0.05, 1.0), float4(1.80, 1.40, 0.40, 1.0), MenuAction.SfxDown));
        push(this.buttons, make_button(18, 1, 0, 0, float4(0.40, 0.30, 0.05, 1.0), float4(1.80, 1.40, 0.40, 1.0), MenuAction.SfxUp));
        clear(this.titleCells);
        clear(this.startBorderCells);
        this.add_rect_outline(this.startBorderCells, 11, 6, 2, 1);
        clear(this.musicMinusLabel);
        push(this.musicMinusLabel, int2(3, 0));
        clear(this.musicPlusLabel);
        push(this.musicPlusLabel, int2(7, 0));
        clear(this.sfxMinusLabel);
        push(this.sfxMinusLabel, int2(14, 0));
        clear(this.sfxPlusLabel);
        push(this.sfxPlusLabel, int2(18, 0));
    }
    on_beat(beatIndex, audioTime, arena, player, audio) {
    }
    stamp_cells(arena, cells, lift, color) {
        if (arena == null) {
            return;
        }
        for (let c of cells) {
            let cIdx = c.x * arena.gridSize + c.y;
            if (cIdx >= 0 && cIdx < length(arena.cells)) {
                arena.cells[cIdx].targetPos.y = lift;
                arena.cells[cIdx].targetColor = copyValue(color);
            }
        }
    }
    on_update_logic(audioTime, vitality, highlight, arena) {
        if (arena == null) {
            return;
        }
        let baseGround = float4(0.05, 0.06, 0.10, 1.0);
        let overlay = arena.current_ground_overlay(audioTime);
        let groundFinal = lerp(baseGround, float4(overlay.x, overlay.y, overlay.z, 1.0), overlay.w);
        arena.set_ground_color(groundFinal);
        let baseCol = float4(0.10, 0.11, 0.16, 1.0);
        let i = 0;
        for (let ix of range(arena.gridSize)) {
            for (let iz of range(arena.gridSize)) {
                if (arena.cells[i].cellType == CellType.Floor) {
                    arena.cells[i].targetPos.y = 0.0;
                    arena.cells[i].targetColor = copyValue(baseCol);
                }
                i++;
            }
        }
        let titleLift = 0.4 + sin(audioTime * 2.5) * 0.08;
        let shimmer = 0.7 + sin(audioTime * 3.0) * 0.3;
        let titleCol = mul(float4(0.55, 0.85, 1.45, 1.0), shimmer);
        this.stamp_cells(arena, this.titleCells, titleLift, titleCol);
        let labelCol = float4(0.20, 0.40, 0.80, 1.0);
        this.stamp_cells(arena, this.musicMinusLabel, 0.18, labelCol);
        this.stamp_cells(arena, this.musicPlusLabel, 0.18, labelCol);
        let sfxLabelCol = float4(0.80, 0.55, 0.20, 1.0);
        this.stamp_cells(arena, this.sfxMinusLabel, 0.18, sfxLabelCol);
        this.stamp_cells(arena, this.sfxPlusLabel, 0.18, sfxLabelCol);
        let borderPulse = 0.8 + sin(audioTime * 4.0) * 0.4;
        let borderCol = mul(float4(0.10, 1.00, 0.40, 1.0), borderPulse);
        this.stamp_cells(arena, this.startBorderCells, 0.10 + sin(audioTime * 4.0) * 0.05, borderCol);
        let musicLit = int(saturate(this.musicVolume) * 10.0 + 0.999);
        let sfxLit = int(saturate(this.sfxVolume) * 10.0 + 0.999);
        let liftBar = 0.18 + sin(audioTime * 3.0) * 0.04;
        for (let k of range(10)) {
            let mx = 2 + k;
            let mIdx = mx * arena.gridSize + 10;
            if (mIdx >= 0 && mIdx < length(arena.cells) && arena.cells[mIdx].cellType == CellType.Floor) {
                if (k < musicLit) {
                    arena.cells[mIdx].targetPos.y = liftBar + 0.25;
                    arena.cells[mIdx].targetColor = float4(0.30, 0.85, 1.80, 1.0);
                }
                else {
                    arena.cells[mIdx].targetPos.y = 0.04;
                    arena.cells[mIdx].targetColor = float4(0.10, 0.18, 0.28, 1.0);
                }
            }
            let sx = 12 + k;
            if (sx < arena.gridSize) {
                let sIdx = sx * arena.gridSize + 10;
                if (sIdx >= 0 && sIdx < length(arena.cells) && arena.cells[sIdx].cellType == CellType.Floor) {
                    if (k < sfxLit) {
                        arena.cells[sIdx].targetPos.y = liftBar + 0.25;
                        arena.cells[sIdx].targetColor = float4(1.80, 1.30, 0.40, 1.0);
                    }
                    else {
                        arena.cells[sIdx].targetPos.y = 0.04;
                        arena.cells[sIdx].targetColor = float4(0.28, 0.20, 0.08, 1.0);
                    }
                }
            }
        }
        for (let [bIdx, b] of this.buttons.entries()) {
            let onMe = (this.playerGridX >= b.minX && this.playerGridX <= b.maxX
                && this.playerGridZ >= b.minZ && this.playerGridZ <= b.maxZ);
            for (let bx of range(b.minX, b.maxX + 1)) {
                for (let bz of range(b.minZ, b.maxZ + 1)) {
                    let cIdx = bx * arena.gridSize + bz;
                    if (cIdx >= 0 && cIdx < length(arena.cells)) {
                        let lift = 0.5;
                        let col = copyValue(b.color);
                        if (onMe) {
                            arena.cells[cIdx].targetPos.y = lift + 0.25 + sin(audioTime * 6.0) * 0.08;
                            col = lerp(b.color, b.glowColor, 0.7 + sin(audioTime * 6.0) * 0.3);
                        }
                        else {
                            arena.cells[cIdx].targetPos.y = lift;
                        }
                        arena.cells[cIdx].targetColor = copyValue(col);
                    }
                }
            }
        }
    }
    on_update_visuals(dt) {
    }
    is_complete() {
        return false;
    }
    set_volume_indicators(musicV, sfxV) {
        this.musicVolume = musicV;
        this.sfxVolume = sfxV;
    }
    active_zone_kind() {
        let z = this.get_active_zone();
        if (z < 0) {
            return 0;
        }
        let a = copyValue(this.buttons[z].action);
        if (a == MenuAction.Start) {
            return 1;
        }
        if (a == MenuAction.MusicUp || a == MenuAction.MusicDown) {
            return 2;
        }
        if (a == MenuAction.SfxUp || a == MenuAction.SfxDown) {
            return 3;
        }
        return 0;
    }
    get_active_zone() {
        for (let [idx, b] of this.buttons.entries()) {
            if (this.playerGridX >= b.minX && this.playerGridX <= b.maxX
                && this.playerGridZ >= b.minZ && this.playerGridZ <= b.maxZ) {
                return idx;
            }
        }
        return -1;
    }
    consume_action() {
        let zone = this.get_active_zone();
        let act = copyValue(MenuAction.None);
        if (zone < 0) {
            this.lastZoneId = -1;
            return act;
        }
        let b = this.buttons[zone];
        let isVolume = (b.action == MenuAction.MusicUp || b.action == MenuAction.MusicDown
            || b.action == MenuAction.SfxUp || b.action == MenuAction.SfxDown);
        if (isVolume) {
            const now = get_time();
            if (now >= this.cooldownUntil) {
                act = copyValue(b.action);
                this.cooldownUntil = now + 0.4;
            }
        }
        else {
            if (zone != this.lastZoneId) {
                act = copyValue(b.action);
            }
        }
        this.lastZoneId = copyValue(zone);
        return act;
    }
}


const GRID_SIZE = 22, INTRO_DURATION = 2.4, FINALE_DURATION = 5.5;
const gold = '#f2be5c', alabaster = '#ede6d8';
const STAGES = [
    ['I', 'Pearl Wave', 'Sealed Monolith', 'chrome.mp3', 144.0, 0, make_chrome_beats],
    ['II', 'Ring Archipelago', 'Parted Shell', 'chrome.mp3', 144.0, 0, make_chrome_beats],
    ['III', 'Golden Caldera', 'Shifting Cube', 'chrome.mp3', 144.0, 0, make_chrome_beats],
    ['IV', 'Shadow Grove', 'Cruciform Core', 'animus2.wav', 98.5, 0, make_animus2_beats],
    ['V', 'Sky Sanctuary', 'Celestial Sphere', 'animus.wav', 75.0, 0, make_animus_beats]
].map(([label, world, form, file, length, offset, beats], index) =>
    ({ index, label, world, form, track: 'assets/' + file, length, offset, beats }));
const ACTS = STAGES;
const arenaMask = new Uint8Array(GRID_SIZE ** 2);
const resonanceNodes = [], shockwaves = [], bolts = [];
const cardinal = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const moveInputs = new Map([17, 30, 31, 32].map((code, i) => [code, cardinal[i]]));
const tile = (x, z) => x * GRID_SIZE + z;
const point = idx => ({ gx: floor(idx / GRID_SIZE), gz: idx % GRID_SIZE, idx });
const inBounds = (x, z) => x >= 0 && z >= 0 && x < GRID_SIZE && z < GRID_SIZE;
const walkable = (x, z) => inBounds(x, z) && arenaMask[tile(x, z)] === 1;
const heroTile = () => tile(player.gridX, player.gridZ);
const heal = () => { player.hp = min(player.maxHp, player.hp + 1); };
const timer = (t, dt, end) => t + dt >= end - 1e-10 ? end : t + dt;
export function calderaTerrace(gx, gz) {
    const radius = Math.hypot(gx - 10.5, gz - 10.5);
    return radius < 5.0 ? 0 : radius < 8.5 ? 1 : 2;
}
function islandFloor(x, z) {
    const bank = n => n < 8 || n > 13;
    return (bank(x) && bank(z)) || (bank(z) && [5, 6, 15, 16].includes(z))
        || (bank(x) && [5, 6, 15, 16].includes(x));
}
function stageHeight(stage, x, z, t) {
    switch (stage) {
        case 0: return .22 * sin(.55 * Math.hypot(x - 11, z - 11) - t * 1.5);
        case 1: return islandFloor(x, z) ? .35 : -7;
        case 2: return calderaTerrace(x, z) * .85;
        case 3: return .62 + .4 * sin(x * .5 + t * .3) + .36 * cos(z * .45 - t * .2);
        default: return .65 + .22 * cos(x * .6 + z * .33 - t);
    }
}
const worldTransition = { active: false, kind: '', fromStage: 0, toStage: 0, progress: 0, name: '', timer: 0, duration: 0 };
const windingPath = { active: false, cells: [], cellSet: new Set(), collapsedIdx: -1, headIdx: 0, nextTargetIdx: 0, goalIdx: 0, progress: 0 };
const livingBridge = { active: false, leftX: 8, rightX: 13, startZ: 1, goalZ: 20, crossRows: [1,6,11,16,20],
    cellSet: new Set(), bloomedCells: new Set(), blockers: [], progress: 0 };
const spiralCutscene = { active: false, timer: 0, duration: 7.5, rings: [], hitsCount: 0 };
const cloudHop = { active: false, islands: [], activeIsland: 0, goalCell: -1, progress: 0, vault: null, strike: null };
const finisher = { active: false, startTime: 0, hitTime: 0, duration: 0, strikes: 0, required: 1, progress: 0, misses: 0 };
const timingFeedback = { kind: '', at: 0 };
const eventBanner = { text: '', sub: '', until: 0, color: gold };
const feedback = kind => Object.assign(timingFeedback, { kind, at: runElapsed });
const banner = (text, sub, duration = 1.2) => Object.assign(eventBanner, { text, sub, color: gold, until: runElapsed + duration });
let state = GameState.Menu, levelIndex = 0, subMode = 'Menu';
let introTimer = 0, finaleTimer = 0, finaleOrigin = float3(), cutsceneBars = 0;
let runElapsed = 0, cameraShake = 0, transitionPhase = 0, transitionTimer = 0;
let hitstopTimer = 0, cameraPunch = 0, cameraTrauma = 0, playerHurtFlash = 0, bossHitPulse = 0;
let musicMode = 'suite';
const impactBursts = [], floorRipples = [], fallingPillars = [];
function burst(kind, pos, count) {
    impactBursts.push({ id: ++serial, kind, x: pos.x, y: pos.y, z: pos.z, count,
        startTime: audio.music_time(), duration: kind === 'stage' ? 1 : .65, seed: serial * 2.39996 });
}
function ripple(kind, x, z, t) {
    floorRipples.push({ id: ++serial, kind, x, z, startTime: t, duration: .8,
        maxRadius: kind === 'stage' ? 17 : kind === 'slam' ? 9 : 4 });
}
function add_trauma(amount) {
    cameraTrauma = saturate(cameraTrauma + amount);
    cameraShake = cameraTrauma ** 2;
}
function decay_spectacle(dt, t) {
    hitstopTimer = max(0, hitstopTimer - dt);
    cameraPunch = max(0, cameraPunch - 5.5 * dt);
    playerHurtFlash = max(0, playerHurtFlash - 2.6 * dt);
    bossHitPulse = max(0, bossHitPulse - 3.4 * dt);
    add_trauma(-2 * dt);
    if (boss) boss.hitRecoil = max(0, boss.hitRecoil - 3.8 * dt);
    for (const events of [impactBursts, floorRipples]) {
        for (let i = events.length - 1; i >= 0; i--)
            if (t >= events[i].startTime + events[i].duration) events.splice(i, 1);
    }
    for (let i = fallingPillars.length - 1; i >= 0; i--) {
        const p = fallingPillars[i];
        if (p.resolved && t >= p.resolvedTime + .45) fallingPillars.splice(i, 1);
    }
}
let serial = 0, nextNodeBeat = 0, nodeSequence = 0, momentum = 0, pathBeats = 0;
let arena, player, rhythm, audio, ui, currentLevel, menuLevel, boss;
let currentEnv = new EnvironmentSettings(), currentTransitionStyle = new TransitionStyle();
let cameraFrom, cameraTo;
const walls = { cubes: [] }, decorations = { cubes: [] };

class PlayerCube {
    maxHp = 5;
    nodeId = create_cube(float3(), float3(.8));
    currentPos = float3();
    targetPos = float3();
    get gx() { return this.gridX; }
    get gz() { return this.gridZ; }
    place(x, z, snap = false) {
        this.gridX = x;
        this.gridZ = z;
        this.targetPos = float3(x - 11, .85, z - 11);
        if (snap) this.currentPos = copyValue(this.targetPos);
    }
    reset() {
        this.hp = this.maxHp;
        this.combo = 0;
        this.damageFlashUntil = this.hitFlashUntil = this.iframesUntil = -1;
        this.mode = 'STRIKE';
    }
    reset_stats() { this.totalHits = this.totalMisses = this.bestCombo = this.perfects = this.shatters = this.parries = 0; }
    hit(t, bonus = 1) {
        this.combo += bonus;
        this.bestCombo = max(this.bestCombo, this.combo);
        this.totalHits++;
        this.hitFlashUntil = t + .18;
    }
    miss() { this.combo = 0; this.totalMisses++; feedback('miss'); audio.play_miss(); }
    take_damage(t, amount = 1) {
        if (t < this.iframesUntil || this.hp <= 0) return false;
        this.hp = max(0, this.hp - amount);
        this.combo = 0;
        this.iframesUntil = t + 1.5;
        this.damageFlashUntil = t + .4;
        playerHurtFlash = 1;
        hitstopTimer = max(hitstopTimer, .065);
        add_trauma(.85);
        burst('player', this.currentPos, 9);
        feedback('hit');
        audio.play_damage();
        return true;
    }
    is_invulnerable(t) { return t < this.iframesUntil; }
    is_dead() { return !this.hp; }
    update(dt, t) {
        this.targetPos.y = arena.cells[heroTile()].currentPos.y + .85;
        const vault = cloudHop.vault;
        if (vault) {
            const p = saturate((runElapsed - vault.start) / vault.duration);
            this.currentPos = lerp(vault.from, vault.to, smoothstep(p));
            this.currentPos.y += 2.4 * sin(PI * p);
        } else this.currentPos = lerp(this.currentPos, this.targetPos, 1 - exp(-18 * dt));
        set_position(this.nodeId, this.currentPos);
        this.nodeId.surface = 'hero';
        this.nodeId.key = 'player';
        this.nodeId.Mesh.color = t < this.damageFlashUntil ? float4(.82,.43,.38,1)
            : t < this.hitFlashUntil ? float4(.95,.75,.36,1) : float4(.969,.957,.925,1);
    }
}

class MonolithStage extends LevelBase {
    constructor(stage, monolith) { super(); this.act = stage; this.boss = monolith; }
    get_boss_base() { return this.boss; }
    get_boss_position() { return this.boss.get_position(); }
    apply_boss_damage(damage) { return this.boss.take_damage(damage); }
    get_display_name() { return this.act.label; }
    get_display_subtitle() { return this.act.world; }
    get_beats() { return score_for(this.act.index).beats(); }
    get_music_path() { return score_for(this.act.index).track; }
    get_music_length() { return score_for(this.act.index).length; }
    get_music_offset() { return this.act.offset; }
    is_complete() { return this.boss.health <= this.boss.threshold; }
    get_env_settings() {
        const env = new EnvironmentSettings();
        env.cameraYaw = [.14, -.18, .24, -.25, .16][this.act.index];
        env.cameraHeight = [15, 16, 17, 15, 17][this.act.index];
        env.cameraDistance = 21;
        env.cameraLookAt = float3(0, 1, 0);
        return env;
    }
}

const patterns = [
    ['half-left', 'checker-4x4', 'cross-domino', 'half-right', 'checker-4x4', 'half-north', 'half-south'],
    ['needle-row', 'press-x', 'island-diag-a', 'needle-column', 'press-z', 'island-diag-b', 'causeway-sweep'],
    ['inner-terrace', 'caldera-sweep', 'mid-terrace', 'meteor-drop', 'outer-terrace', 'caldera-sweep'],
    ['shadow-beams', 'checker-4x4', 'root-labyrinth', 'shadow-beams'],
    ['starburst', 'press-x', 'sky-pillars', 'quadrant-a', 'press-z', 'starburst', 'quadrant-b', 'sky-pillars']
];
function attackName(kind) {
    if (kind === 'checker-4x4') return 'GRAND CHECKERBOARD';
    if (kind === 'press-x' || kind === 'press-z') return 'CONVERGING WALLS';
    if (kind.startsWith('half-')) return 'TECTONIC LIFT';
    if (kind.startsWith('needle-')) return 'NEEDLE ERUPTION';
    if (kind.endsWith('-terrace')) return 'TERRACE CASCADE';
    if (kind.startsWith('island-diag')) return 'ISLAND SURGE';
    if (kind.startsWith('quadrant-')) return 'QUADRANT INVERSION';
    if (kind === 'starburst') return 'ORBITAL STARBURST';
    return kind.toUpperCase().replace(/-/g, ' ');
}
function patternContains(kind, x, z, seq, origin) {
    switch (kind) {
        case 'checker-4x4': return ((floor(x / 4) + floor(z / 4) + seq) & 1) === 0;
        case 'press-x':
        case 'press-z': {
            const center = 7 + (seq % 3) * 3;
            return abs((kind === 'press-x' ? x : z) - center) > 2;
        }
        case 'half-left': return x < 11;
        case 'half-right': return x >= 11;
        case 'half-north': return z >= 11;
        case 'half-south': return z < 11;
        case 'cross-domino': return abs(x - origin.gx) <= 1 || abs(z - origin.gz) <= 1;
        case 'island-diag-a': return abs(x - z) < 3;
        case 'island-diag-b': return abs(x + z - 21) < 3;
        case 'causeway-sweep': return (x >= 8 && x <= 13) || (z >= 8 && z <= 13);
        case 'caldera-sweep': return (x + 2*z + seq) % 12 < 4;
        case 'root-labyrinth': return (x + floor(z / 3) + seq) % 5 < 2;
        case 'quadrant-a': return (x < 11) === (z < 11);
        case 'quadrant-b': return (x < 11) !== (z < 11);
        case 'needle-row': return z === origin.gz;
        case 'needle-column': return x === origin.gx;
        case 'inner-terrace': return calderaTerrace(x, z) === 0;
        case 'mid-terrace': return calderaTerrace(x, z) === 1;
        case 'outer-terrace': return calderaTerrace(x, z) === 2;
    }
    const star = kind === 'starburst', angle = seq * PI / 8;
    const dx = x - (star ? 10.5 + 5 * cos(angle) : 10.5);
    const dz = z - (star ? 10.5 + 5 * sin(angle) : 10.5);
    const r = Math.hypot(dx, dz), spacing = star ? PI / 4 : PI / 2;
    const a = Math.atan2(dz, dx) - angle;
    return (!star || r < 5.5) && abs(r * sin(a - round(a / spacing) * spacing)) < .65;
}
function pillar_zones(kind, origin, seq) {
    const meteor = kind === 'meteor-drop', side = meteor ? 3 : 2;
    const anchors = [[origin.gx, origin.gz], [21-origin.gx, 21-origin.gz],
        [21-origin.gx, origin.gz], [origin.gx, 21-origin.gz]];
    return anchors.slice(0, meteor ? 2 + floor(seq / 6) % 2 : 4).map(([x,z], i) => {
        // Keep the four footprints in separate quadrants even when the hero is at the centre.
        const west = (origin.gx < 11) !== (i === 1 || i === 2);
        const south = (origin.gz < 11) !== (i === 1 || i === 3);
        const gx = clamp(x, west ? 1 : 12, west ? 8 : 19);
        const gz = clamp(z, south ? 1 : 12, south ? 8 : 19);
        const cells = [];
        for (let dx = 0; dx < side; dx++) for (let dz = 0; dz < side; dz++)
            cells.push(tile(gx + dx - Number(meteor), gz + dz - Number(meteor)));
        return { gx, gz, cells, delay: meteor ? 0 : i };
    });
}
function falling_pillar(kind, gx, gz, spawnTime, slamTime) {
    const p = { id: ++serial, kind, gx, gz, idx: tile(gx,gz), spawnTime, slamTime,
        startY: kind === 'meteor' ? 15 : 16, size: kind === 'meteor' ? 2.6 : kind === 'pillar' ? 1.85 : 1,
        resolved: false, resolvedTime: -1 };
    fallingPillars.push(p);
    return p;
}
const noLift = Object.freeze({ lift: 0, danger: 0, impact: 0, isEdge: false });
const SLAM_GRACE = .14;
class Boss_Monolith {
    maxHealth = 200;
    health = 200;
    hitRecoil = 0;
    hitFlashUntil = -1;
    actIndex = 0;
    pendingAttacks = [];
    pendingImpacts = [];
    tectonicSlabs = [];
    phaseChanges = [];
    nodeId = create_cube(float3(0, 4, 0), float3(.82));
    // The heart is the origin of the same 27-piece sculpture in every stage.
    pieces = Array.from({ length: 27 }, (_, i) => {
        const node = i === 13 ? this.nodeId : create_cube(float3(), float3(.82));
        node.Mesh.color = i === 13 ? float4(.95,.745,.36,1) : i % 2 ? float4(.93,.90,.85,1) : float4(.14,.15,.19,1);
        return node;
    });
    get_position() { return this.nodeId.worldPosition; }
    visual_yaw() { return this.yaw; }
    visual_pose() { return { ...this.get_position(), yaw: this.yaw, lift: 0 }; }
    hp_phase() { return this.actIndex + 1; }
    is_dead() { return this.health <= 0; }
    get threshold() { return max(1, 160 - this.actIndex * 40); }
    get damageRatio() { return saturate(1 - this.health / this.maxHealth); }
    enter_act(index) {
        this.actIndex = index;
        this.phaseChanges = [{ at: audio.music_time(), x: 0, z: 0 }];
        this.sequence = this.waveSequence = 0;
        this.yaw = this.hitShake = this.chargeLevel = 0;
        this.hitFlashUntil = -1;
        this.clear_hazards();
    }
    clear_hazards() {
        this.pendingImpacts.length = this.pendingAttacks.length = this.tectonicSlabs.length = 0;
        for (const cell of arena.cells) if (cell.cellType === CellType.DangerZone) cell.cellType = CellType.Floor;
        resonanceNodes.length = bolts.length = shockwaves.length = 0;
        this.chargeLevel = 0;
        fallingPillars.length = 0;
    }
    destroy_self() { this.clear_hazards(); for (const node of this.pieces) remove_node(node); }
    take_damage(amount) {
        if (subMode !== 'Battle' || state !== GameState.Playing || !(amount > 0)) return false;
        this.health = max(this.threshold, this.health - amount);
        const stageStartHealth = this.maxHealth - this.actIndex * 40;
        if (this.phaseChanges.length === 1 && this.health <= (stageStartHealth + this.threshold) / 2) {
            this.phaseChanges.push({ at: audio.music_time(), x: player.gridX - 11, z: player.gridZ - 11 });
            if (this.health > this.threshold) audio.play_phase();
        }
        const heavy = amount >= 6, pos = this.get_position();
        this.hitFlashUntil = audio.music_time() + .22;
        this.hitShake = this.hitRecoil = max(this.hitRecoil, heavy ? 1 : .65);
        bossHitPulse = 1;
        cameraPunch = max(cameraPunch, heavy ? .85 : .45);
        add_trauma(heavy ? .55 : .35);
        burst('boss', pos, heavy ? 14 : 9);
        if (this.health === this.threshold) {
            burst('stage', pos, 18);
            ripple('stage', pos.x, pos.z, audio.music_time());
            hitstopTimer = .11;
            cameraPunch = 1;
            add_trauma(1);
            audio.play_stage_break();
            this.clear_hazards();
            if (levelIndex === 4) begin_finisher();
            else begin_transition();
        }
        return true;
    }
    // Continue the chart in the same time coordinates until an in-flight wave has passed.
    hazard_beat_time(beat) {
        const chart = rhythm.beats;
        if (beat < chart.length) return chart[beat];
        const first = chart.findIndex(t => t >= audio.musicLoopStart);
        const next = first < 0 ? undefined : chart[first + beat - chart.length];
        return next === undefined ? Infinity : audio.musicLength + next - audio.musicLoopStart;
    }
    hazard_horizon(beat, slabs = [], waves = shockwaves) {
        let last = max(beat, ...this.pendingAttacks.map(a => a.executeBeat),
            ...this.tectonicSlabs.map(s => s.slamBeat), ...slabs.map(s => s.slamBeat));
        for (const w of waves) {
            const end = w.expandTime + w.maxRadius/w.speed;
            while (this.hazard_beat_time(last + 1) <= end) last++;
        }
        return last;
    }
    slab_escape_tiles(beat, slamBeat, extraAttack, proposedSlab, waves = shockwaves) {
        const strikes = extraAttack ? [...this.pendingAttacks, extraAttack] : this.pendingAttacks;
        const slabs = this.tectonicSlabs.concat(proposedSlab || []);
        const waveHits = (idx, from, to) => waves.some(w => wave_crosses(w, idx, from, to));
        if (waveHits(heroTile(), this.hazard_beat_time(beat), this.hazard_beat_time(beat+1))) return new Set();
        if (!walkable(player.gridX, player.gridZ)) return new Set();
        let reachable = new Set([heroTile()]);
        for (let b = beat + 1; b <= slamBeat; b++) {
            const blocked = new Set(strikes.filter(a => a.executeBeat === b).map(a => tile(a.gridX, a.gridZ)));
            for (const slab of slabs) if (!slab.resolved && slab.slamBeat === b)
                for (const i of slab.cellSet) blocked.add(i);
            if (waves.length) {
                const from = this.hazard_beat_time(b), to = this.hazard_beat_time(b+1);
                for (let i = 0; i < arenaMask.length; i++)
                    if (arenaMask[i] && waveHits(i, from, to)) blocked.add(i);
            }
            const next = new Set();
            for (const i of reachable) {
                const { gx, gz } = point(i);
                if (!blocked.has(i)) next.add(i);
                for (const [dx, dz] of cardinal) {
                    const x = gx + dx, z = gz + dz, idx = tile(x, z);
                    if (walkable(x, z) && !blocked.has(idx)) next.add(idx);
                }
            }
            reachable = next;
            if (!next.size) break;
        }
        return reachable;
    }
    spawn_slab(beat) {
        const chart = rhythm.beats, seq = this.sequence, origin = point(heroTile());
        const options = patterns[levelIndex], kind = options[seq % options.length];
        const drops = kind === 'meteor-drop' || kind === 'sky-pillars';
        const zones = drops ? pillar_zones(kind, origin, seq) : [{ delay: 0, cells: [] }];
        if (!drops) {
            for (let i = 0; i < arenaMask.length; i++) {
                const { gx, gz } = point(i);
                if (arenaMask[i] && patternContains(kind, gx, gz, seq, origin)) zones[0].cells.push(i);
            }
        }
        // A player deep inside a half-board attack may need more than four steps to escape.
        for (let lead = 4; lead <= 12; lead++) {
            const slabs = zones.map(zone => {
                const slamBeat = beat + lead + zone.delay;
                return { kind, sequence: seq, cells: zone.cells, cellSet: new Set(zone.cells), spawnBeat: beat,
                    slamBeat, spawnTime: chart[beat], slamTime: chart[slamBeat], resolved: false, resolvedTime: -1,
                    maxHeight: [2.8, 4.2, 2.7, 1.9, 2.6][levelIndex] };
            });
            if (slabs.some(s => s.slamTime === undefined)) return;
            if (!this.slab_escape_tiles(beat, this.hazard_horizon(beat, slabs), null, slabs).size) continue;
            for (const [j, slab] of slabs.entries()) {
                slab.id = ++serial;
                slab.edgeCells = slab.cells.filter(i => {
                    const { gx, gz } = point(i);
                    return cardinal.some(([dx,dz]) => !walkable(gx+dx,gz+dz) || !slab.cellSet.has(tile(gx+dx,gz+dz)));
                });
                slab.edgeSet = new Set(slab.edgeCells);
                if (drops) slab.pillar = falling_pillar(kind === 'meteor-drop' ? 'meteor' : 'pillar',
                    zones[j].gx, zones[j].gz, slab.spawnTime, slab.slamTime);
                this.tectonicSlabs.push(slab);
            }
            this.sequence++;
            banner(attackName(kind), 'STEP TO SAFE GROUND');
            return;
        }
    }
    get_tile_lift(i, t) {
        const slab = this.tectonicSlabs.find(s => s.cellSet.has(i))
            || this.tectonicSlabs.find(s => s.kind === 'shadow-beams' && !s.resolved);
        if (!slab) return noLift;
        const p = saturate((t - slab.spawnTime) / (slab.slamTime - slab.spawnTime));
        if (!slab.cellSet.has(i)) {
            if (slab.kind !== 'shadow-beams' || slab.resolved || p >= .75) return noLift;
            // The moving beams settle onto the marked impact cells one beat before the slam.
            const { gx, gz } = point(i);
            const angleStep = slab.sequence - 1 + smoothstep(p / .75);
            if (!patternContains('shadow-beams', gx, gz, angleStep)) return noLift;
            return { lift: .55 * sin(PI*p/.75), danger: 0, impact: 0, isEdge: false };
        }
        const impact = slab.resolved ? saturate(1 - (t - slab.resolvedTime) / .32) : 0;
        return { lift: slab.maxHeight * (slab.resolved ? impact ** 4 : smoothstep(p)),
            impact, danger: slab.resolved ? 0 : .2 + .8 * p, isEdge: slab.edgeSet.has(i) };
    }
    on_beat(beat) {
        const beatTime = rhythm.beats[beat];
        for (const a of this.pendingAttacks) if (a.executeBeat === beat) {
            const i = tile(a.gridX, a.gridZ);
            arena.cells[i].lastStrike = beatTime;
            ripple('strike', a.gridX-11, a.gridZ-11, beatTime);
            arena.cells[i].cellType = CellType.Floor;
            this.pendingImpacts.push({ at: beatTime + SLAM_GRACE, cells: new Set([i]) });
        }
        this.pendingAttacks = this.pendingAttacks.filter(a => a.executeBeat > beat);
        for (const s of this.tectonicSlabs) if (!s.resolved && beat === s.slamBeat) {
            s.resolved = true;
            s.resolvedTime = beatTime;
            if (s.pillar) Object.assign(s.pillar, { resolved: true, resolvedTime: beatTime });
            ripple('slam', s.pillar ? s.pillar.gx-11 : 0, s.pillar ? s.pillar.gz-11 : 0, beatTime);
            this.pendingImpacts.push({ at: beatTime + SLAM_GRACE, cells: s.cellSet });
            audio.play_slam();
        }
        if ((levelIndex === 0 && beat >= 4 && beat % 12 === 4) ||
            (levelIndex === 1 && beat % 10 === 0) ||
            (levelIndex >= 2 && beat % 8 === 0)) this.spawn_slab(beat);
        const strikeDue = levelIndex === 0 ? beat % 6 === 3 : beat % 4 === 2;
        if (strikeDue && rhythm.beats[beat + 2] !== undefined) {
            const strike = { gridX: player.gridX, gridZ: player.gridZ, spawnedAtBeat: beat, executeBeat: beat + 2 };
            const last = this.hazard_horizon(strike.executeBeat);
            if (this.slab_escape_tiles(beat, last, strike).size) {
                this.pendingAttacks.push(strike);
                arena.cells[heroTile()].cellType = CellType.DangerZone;
            }
        }
        if (beat >= nextNodeBeat) spawn_nodes(beat);
        if ((levelIndex === 0 && beat >= 16 && beat % 16 === 9) ||
            (levelIndex === 3 && beat % 12 === 7) ||
            (levelIndex === 4 && beat % 10 === 7)) spawn_wave(beat);
    }
    resolve_impacts(t, tileBeforeInput) {
        while (this.pendingImpacts.length && this.pendingImpacts[0].at <= t + 1e-10) {
            const impact = this.pendingImpacts.shift();
            // Input belongs to this frame. A move after the deadline cannot change the earlier landing.
            const occupied = t > impact.at + 1e-10 ? tileBeforeInput : heroTile();
            if (impact.cells.has(occupied)) player.take_damage(impact.at);
        }
    }
    update(dt, t) {
        this.tectonicSlabs = this.tectonicSlabs.filter(s => !s.resolved || t - s.resolvedTime < .32);
        const s = this.tectonicSlabs.find(s => !s.resolved);
        this.chargeLevel = s ? saturate((t - s.spawnTime) / (s.slamTime - s.spawnTime)) : 0;
        this.hitShake = max(0, this.hitShake - 3.2 * dt);
        this.yaw = .12 * runElapsed;
        if (!hitstopTimer) update_sculpture(this);
    }
}


function stage_pose(stage, i, t) {
    const x = floor(i / 9) - 1, y = floor(i / 3) % 3 - 1, z = i % 3 - 1;
    if (i === 13) return float3();
    const n = i < 13 ? i : i - 1;
    if (stage === 3) {
        const axis = n % 6, distance = (1 + floor(n / 6)) * .96 * (axis % 2 ? -1 : 1);
        return float3(axis < 2 ? distance : 0, axis >= 2 && axis < 4 ? distance : 0, axis >= 4 ? distance : 0);
    }
    if (stage === 4) {
        const h = 1 - 2 * (n + .5) / 26, r = sqrt(1 - h*h), a = n * 2.39996 + t * .24;
        return float3(3.2*r*cos(a), 3.2*h, 3.2*r*sin(a));
    }
    const a = stage === 2 ? t * (y === 0 ? -.48 : .38) : 0;
    const spacing = [1, 1.55, 1.3][stage];
    return float3(spacing * (x*cos(a) - z*sin(a)), spacing*y, spacing * (z*cos(a) + x*sin(a)));
}
function update_sculpture(b) {
    const t = runElapsed, ht = 5 + .18*sin(2*t);
    for (let i = 0; i < b.pieces.length; i++) {
        let p = stage_pose(levelIndex, i, t);
        if (worldTransition.active) p = lerp(p, stage_pose(worldTransition.toStage, i, t), smoothstep(worldTransition.progress));
        p.y += ht;
        if (subMode === 'Intro') {
            const u = 1 - smoothstep(saturate((introTimer - .018*i) / 1.8));
            p.x += (i % 3 - 1) * 5*u;
            p.z += (floor(i / 3) % 3 - 1) * 5*u;
            p.y += (7 + i % 5) * u;
        } else if (subMode === 'Finale') {
            const u = smoothstep(finaleTimer / FINALE_DURATION);
            p.x += u*4*sin(i*2.4);
            p.z += u*4*cos(i*2.4);
            p.y += u*(7 + i%5);
        }
        set_position(b.pieces[i], p);
    }
}
function distances(origin, limit) {
    const found = new Map([[origin, 0]]), queue = [origin];
    for (let j = 0; j < queue.length; j++) {
        const i = queue[j], d = found.get(i), { gx, gz } = point(i);
        if (d >= limit) continue;
        for (const [dx, dz] of cardinal) {
            const x = gx + dx, z = gz + dz, idx = tile(x,z);
            if (!walkable(x,z) || found.has(idx)) continue;
            found.set(idx, d + 1);
            queue.push(idx);
        }
    }
    return found;
}
function spawn_nodes(beat) {
    const seq = nodeSequence, chart = rhythm.beats;
    const shatter = seq % 3 === 2;
    const count = seq % 3 === 0 ? [1, 2, 3, 1, 3][levelIndex] : 1;
    const lead = shatter ? 3 : 4 + seq % 2;
    // Retry an unsafe placement on the next beat without losing the third-cycle core.
    nextNodeBeat = beat + 1;
    if (chart[beat + lead + count - 1] === undefined) return;
    const occupied = new Set(resonanceNodes.filter(n => !n.result).map(n => n.idx));
    const safe = shatter ? boss.slab_escape_tiles(beat, beat + lead) : null;
    const valid = [...distances(heroTile(), lead)]
        .filter(([i, d]) => d >= (shatter ? 1 : 2) && !occupied.has(i) && (!safe || safe.has(i))).map(([i]) => i);
    // Lay links on successive neighbours. Every link lies within the same reachable 2..5 step band.
    function route(path) {
        if (path.length === count) return path;
        const { gx, gz } = point(path[path.length - 1]);
        for (const [dx,dz] of cardinal) {
            const idx = tile(gx + dx, gz + dz);
            if (!walkable(gx + dx, gz + dz) || !valid.includes(idx) || path.includes(idx)) continue;
            const result = route([...path, idx]);
            if (result) return result;
        }
    }
    const start = floor(random_range(0, valid.length));
    let path;
    for (let j = 0; j < valid.length && !path; j++) path = route([valid[(start + j) % valid.length]]);
    if (!path && shatter && safe.has(heroTile()) && !occupied.has(heroTile())) path = [heroTile()];
    if (!path) return;
    nodeSequence++;
    nextNodeBeat = beat + (count > 1 ? 14 : 10);
    const chain = { id: count > 1 ? ++serial : 0, next: 1, broken: false };
    path.forEach((idx, j) => {
        const targetTime = chart[beat + j + lead];
        const kind = shatter ? 'shatter' : count > 1 ? 'chain' : levelIndex === 3 && seq % 2 === 0 ? 'hold' : 'tap';
        resonanceNodes.push({ ...point(idx), id: ++serial, chainId: chain.id, order: j + 1, nextIdx: path[j+1] ?? -1,
            kind, spawnTime: chart[beat+j], targetTime, expireTime: targetTime + 1.1, holdBeatsLeft: kind === 'hold' ? 2 : 0,
            triggered: false, result: '', resolvedTime: -1, chain, lastPulse: -2 });
    });
}
function launch_bolt(kind, damage, t, source = player.targetPos) {
    const target = boss.get_position();
    bolts.push({ id: ++serial, kind, damage, startX: source.x, startY: source.y, startZ: source.z,
        targetX: target.x, targetY: target.y, targetZ: target.z, startTime: t, duration: .38, arrived: false,
        x: source.x, y: source.y, z: source.z });
}
function eligible(n, t) {
    return !n.result && n.chain.next === n.order && n.spawnTime <= t && t <= n.expireTime;
}
function nodeDistance(n) { return abs(n.gx-player.gridX) + abs(n.gz-player.gridZ); }
function near_node(t) { return resonanceNodes.some(n => eligible(n,t) && nodeDistance(n) <= (n.kind === 'hold' ? 0 : 1)); }
function strike_node(n, t, beat) {
    if (n.kind === 'hold') {
        if (n.lastPulse === beat || nodeDistance(n)) return false;
        n.holdBeatsLeft = n.lastPulse === beat-1 ? n.holdBeatsLeft - 1 : 1;
        n.lastPulse = beat;
        if (n.holdBeatsLeft) return false;
    }
    n.triggered = true;
    n.result = abs(t - n.targetTime) <= .28 + 1e-10 ? 'perfect' : 'good';
    n.resolvedTime = t;
    n.chain.next++;
    const completed = n.kind === 'chain' && n.nextIdx === -1;
    const source = float3(n.gx-11, arena.cells[n.idx].currentPos.y + 1, n.gz-11);
    const perfect = n.result === 'perfect';
    if (perfect) player.perfects++;
    if (n.kind === 'shatter') {
        player.shatters++;
        [4,3,3].forEach((amount, j) => launch_bolt('shatter', amount, t + .06*j, source));
        hitstopTimer = max(hitstopTimer, .065);
        cameraPunch = max(cameraPunch, .9);
        add_trauma(.55);
        burst('gate', source, 14);
        audio.play_shatter();
        feedback('shatter');
        banner('SHATTER VOLLEY', '10 DAMAGE');
    } else {
        const damage = n.kind === 'hold' ? 10 : n.kind === 'chain' ? (perfect ? 6 : 4) : (perfect ? 7 : 5);
        launch_bolt(n.kind === 'chain' ? 'chain' : 'strike', damage + (completed ? 6 : 0), t, source);
        if (completed || perfect) {
            hitstopTimer = max(hitstopTimer, completed ? .065 : .04);
            add_trauma(completed ? .65 : .35);
            audio.play_perfect();
        } else audio.play_hit();
        feedback(completed ? 'chain' : n.result);
        banner(completed ? 'CHAIN BREAK' : n.kind === 'hold' ? 'RESONANCE SURGE' : n.result.toUpperCase(),
            completed ? '+6 CHAIN DAMAGE' : damage + ' DAMAGE');
    }
    return true;
}
function angleDiff(a, b) {
    return abs(Math.atan2(sin(a - b), cos(a - b)));
}
function in_pillar_shadow(pillar, dx, dz) {
    return Math.hypot(dx, dz) > pillar.dist + .25 &&
        angleDiff(Math.atan2(dz, dx), pillar.angle) <= .30;
}
function cover_pillars(originX, originZ) {
    const candidates = [];
    // BFS visits the closest reachable cover first, including on irregular floors.
    for (const [idx, steps] of distances(heroTile(), 5)) {
        const { gx, gz } = point(idx);
        if (steps < 2 || abs(gx - player.gridX) + abs(gz - player.gridZ) < 2) continue;
        const x = gx - 11, z = gz - 11, dx = x - originX, dz = z - originZ;
        const pillar = { gx, gz, idx, x, z, angle: Math.atan2(dz, dx), dist: Math.hypot(dx, dz) };
        if (pillar.dist && cardinal.some(([ax, az]) =>
            walkable(gx + ax, gz + az) && in_pillar_shadow(pillar, dx + ax, dz + az))) {
            candidates.push(pillar);
        }
    }
    for (let j = 1; j < candidates.length; j++) {
        for (let i = 0; i < j; i++) {
            if (angleDiff(candidates[i].angle, candidates[j].angle) >= .55)
                return [candidates[i], candidates[j]];
        }
    }
    return candidates.slice(0, 1);
}
function spawn_wave(beat) {
    const { x: originX, z: originZ } = boss.get_position(), seq = boss.waveSequence++;
    const startTime = rhythm.beats[beat], next = future_beat(2, startTime);
    const expandTime = Number.isFinite(next) && next > startTime ? next : startTime + .96;
    const playerAngle = Math.atan2(player.gridZ - 11 - originZ, player.gridX - 11 - originX);
    const coverPillars = cover_pillars(originX, originZ);
    if (!coverPillars.length) return;
    const pillarCells = new Set(coverPillars.map(p => p.idx)), shadowCells = new Set(pillarCells);
    for (let i = 0; i < arenaMask.length; i++) {
        if (!arenaMask[i]) continue;
        const { gx, gz } = point(i);
        if (coverPillars.some(p => in_pillar_shadow(p, gx - 11 - originX, gz - 11 - originZ)))
            shadowCells.add(i);
    }
    const wave = { id: ++serial, originX, originZ, startTime, expandTime, speed: 6.4, maxRadius: 17,
        safeAngle: playerAngle + (seq % 2 ? .85 : -.85), safeHalfArc: .56, hitPlayer: false,
        coverPillars, pillarCells, shadowCells };
    const waves = [...shockwaves, wave];
    if (!boss.slab_escape_tiles(beat, boss.hazard_horizon(beat, [], waves), null, null, waves).size) return;
    shockwaves.push(wave);
    banner('BREACH WAVE', 'HIDE BEHIND THE PILLARS', 1.6);
}
function wave_radius(w, t) {
    return t < w.expandTime ? 0 : (t - w.expandTime) * w.speed;
}
function wave_crosses(w, idx, from, to) {
    if (w.hitPlayer || to < w.expandTime || w.shadowCells.has(idx)) return false;
    const startRadius = wave_radius(w, from);
    if (startRadius > w.maxRadius) return false;
    const dx = floor(idx / GRID_SIZE) - 11 - w.originX, dz = idx % GRID_SIZE - 11 - w.originZ;
    if (angleDiff(Math.atan2(dz, dx), w.safeAngle) <= w.safeHalfArc) return false;
    const distance = Math.hypot(dx, dz), endRadius = min(w.maxRadius, wave_radius(w, to));
    return distance > startRadius - .60 && distance < endRadius + .60;
}
function can_parry() { return false; }
function combat_input(t, move, strike) {
    if (!move && !strike) return;
    const beat = rhythm.hit_index(t);
    const step = move && beat > player.lastStepBeat;
    const action = strike && beat > player.lastActionBeat;
    let stepped = false;
    if (step) {
        player.lastStepBeat = beat;
        const x = player.gridX + move[0], z = player.gridZ + move[1];
        if (walkable(x,z)) {
            player.place(x,z);
            stepped = true;
        }
    }
    if (action) player.lastActionBeat = beat;
    if (!step && !action) { player.miss(); return; }

    // A movement and a strike may arrive in different frames of the same beat.
    // Award momentum once, while letting both physical controls take effect.
    const fresh = (stepped || action) && beat > rhythm.lastConsumedBeat;
    let struckNode = false;
    if (fresh) {
        rhythm.lastConsumedBeat = beat;
        player.hit(t);
        feedback('good');
        if (++momentum % 8 === 0) launch_bolt('pulse',3,t);
    }
    if ((stepped || action) && beat !== player.lastNodeBeat) {
        const candidates = resonanceNodes.filter(n => eligible(n,t) && nodeDistance(n) <= (action && n.kind !== 'hold' ? 1 : 0));
        candidates.sort((a,b) => abs(a.targetTime-t)-abs(b.targetTime-t));
        if (candidates.length && strike_node(candidates[0],t,beat)) {
            player.lastNodeBeat = beat;
            struckNode = true;
        }
    }
    if (fresh && !struckNode) audio.play_hit();
}
function update_combat(t, move, strike) {
    const tileBeforeInput = heroTile();
    combat_input(t,move,strike);
    while (rhythm.check_beat(t)) {
        const beat = rhythm.currentBeatIndex-1;
        boss.on_beat(beat);
        for (const n of resonanceNodes) if (eligible(n,t) && n.kind === 'hold' && !nodeDistance(n))
            strike_node(n,t,beat);
    }
    boss.resolve_impacts(t, tileBeforeInput);
    for (const n of resonanceNodes) {
        if (n.kind === 'hold' && nodeDistance(n)) { n.lastPulse = -2; n.holdBeatsLeft = 2; }
        if (!n.result && n.chain.next === n.order && t > n.expireTime) {
            n.result = 'miss'; n.resolvedTime = t;
            if (n.kind === 'chain') {
                n.chain.broken = true;
                for (const next of resonanceNodes) {
                    if (next.chainId === n.chainId && next.order > n.order && !next.triggered && !next.result) {
                        next.result = 'cancel';
                        next.triggered = true;
                        next.expireTime = next.resolvedTime = t;
                    }
                }
            }
            player.totalMisses++;
            feedback('miss');
            audio.play_miss();
        }
    }
    for (let i = resonanceNodes.length-1; i >= 0; i--) {
        const n = resonanceNodes[i];
        if (n.result === 'cancel' || (n.result && t - n.resolvedTime > .45)) resonanceNodes.splice(i,1);
    }
    for (let i = shockwaves.length-1; i >= 0; i--) {
        const w = shockwaves[i];
        if (wave_crosses(w, heroTile(), t, t)) { w.hitPlayer = true; player.take_damage(t); }
        if (wave_radius(w, t) > w.maxRadius) shockwaves.splice(i, 1);
    }
    if (player.is_dead()) return;
    for (let i = bolts.length-1; i >= 0; i--) {
        const b = bolts[i], p = saturate((t-b.startTime + 1e-10)/b.duration);
        b.x = lerp(b.startX,b.targetX,p);
        b.y = lerp(b.startY,b.targetY,p) + .8*sin(p*PI);
        b.z = lerp(b.startZ,b.targetZ,p);
        if (p === 1) {
            if (b.arrived) { bolts.splice(i,1); continue; }
            b.arrived = true;
            boss.take_damage(b.damage);
            if (subMode !== 'Battle') return;
        }
    }
}


const transitions = [
    ['Path','THE WINDING PATH',0], ['Spiral','THE RISING SPIRAL',7.5],
    ['LivingBridge','THE LIVING BRIDGE',0], ['CloudHop','THE CLOUD ASCENT',0]
];
function clear_transition() {
    Object.assign(worldTransition, { active:false, kind:'', fromStage:levelIndex, toStage:levelIndex, progress:0, name:'', timer:0, duration:0 });
    Object.assign(windingPath, { active:false, collapsedIdx:-1, headIdx:0, nextTargetIdx:0, goalIdx:0, progress:0 });
    windingPath.cells.length = 0;
    windingPath.cellSet.clear();
    windingPath.gate = null;
    livingBridge.active = false;
    livingBridge.progress = 0;
    livingBridge.blockers.length = 0;
    livingBridge.cellSet.clear();
    livingBridge.bloomedCells.clear();
    Object.assign(spiralCutscene, {active:false,timer:0,hitsCount:0});
    spiralCutscene.rings.length = 0;
    Object.assign(cloudHop, {active:false, activeIsland:0, goalCell:-1, progress:0, vault:null, strike:null});
    cloudHop.islands.length = 0;
    transitionPhase = transitionTimer = pathBeats = 0;
}
function reset_cinematics() {
    clear_transition();
    Object.assign(finisher, { active:false, startTime:0, hitTime:0, duration:0, strikes:0, misses:0, progress:0 });
    introTimer = finaleTimer = cutsceneBars = cameraShake = 0;
    finaleOrigin = float3();
    hitstopTimer = cameraTrauma = cameraPunch = playerHurtFlash = bossHitPulse = 0;
    impactBursts.length = floorRipples.length = fallingPillars.length = 0;
    feedback('');
    banner('', '', 0);
}
function score_for(index) {
    return musicMode === 'single' && subMode !== 'Finale' ? STAGES[0] : STAGES[index];
}
function change_track(index, offset = 0, forceRestart = false) {
    const stage = score_for(index);
    if (audio.musicActive && audio.musicPath === stage.track && !forceRestart) return false;
    const previous = audio.music_time();
    if (audio.musicPaused) audio.pause_music(false);
    audio.crossfade_music(stage.track,stage.length,offset,2);
    rhythm.init_beats(stage.beats());
    rhythm.seek_to_time(offset);
    player.lastStepBeat = player.lastActionBeat = player.lastNodeBeat = rhythm.lastConsumedBeat;
    // Keep immunity and flashes measured in remaining seconds across a track change.
    const delta = offset - previous;
    for (const key of ['iframesUntil','damageFlashUntil','hitFlashUntil']) player[key] += delta;
    shift_spectacle_clock(delta);
    arena.damageFlashUntil += delta;
    if (boss) {
        boss.hitFlashUntil += delta;
        for (const change of boss.phaseChanges) change.at += delta;
    }
    return true;
}
function shift_spectacle_clock(delta) {
    for (const w of shockwaves) {
        w.startTime += delta;
        w.expandTime += delta;
    }
    for (const effect of [...impactBursts, ...floorRipples]) effect.startTime += delta;
    const pillars = new Set(fallingPillars);
    if (livingBridge.active) for (const p of livingBridge.blockers) pillars.add(p);
    for (const p of pillars) {
        p.spawnTime += delta;
        p.slamTime += delta;
        if (p.resolved) p.resolvedTime += delta;
    }
    if (cloudHop.strike) {
        cloudHop.strike.spawnTime += delta;
        cloudHop.strike.slamTime += delta;
    }
}
function enter_stage(index, resetPosition, offset = 0, forceRestart = false) {
    levelIndex = index;
    currentLevel = new MonolithStage(STAGES[index],boss);
    currentEnv = currentLevel.get_env_settings();
    for (let i=0; i<arenaMask.length; i++) {
        const {gx,gz} = point(i);
        arenaMask[i] = index !== 1 || islandFloor(gx,gz) ? 1 : 0;
        arena.cells[i].cellType = arenaMask[i] ? CellType.Floor : CellType.Void;
    }
    if (resetPosition || !walkable(player.gridX,player.gridZ)) player.place(11,5,true);
    subMode = 'Battle';
    change_track(index, offset, forceRestart);
    boss.enter_act(index);
    nextNodeBeat = rhythm.currentBeatIndex;
    nodeSequence = 0;
    ui.show_hud();
    ui.show_title_card(STAGES[index].world, STAGES[index].form, 1.8);
}
function start_battle(index, freshRun) {
    const previousEnv = currentEnv;
    if (boss) boss.destroy_self();
    if (freshRun) { runElapsed = 0; player.reset_stats(); }
    momentum = 0;
    player.reset();
    reset_cinematics();
    boss = new Boss_Monolith();
    boss.health = 200 - 40*index;
    const offset = !freshRun && index === 4 && musicMode === 'suite' ? 16.18 : 0;
    state = GameState.Playing;
    enter_stage(index,true,offset,true);
    if (freshRun) {
        subMode = 'Intro';
        cameraFrom = previousEnv;
        cameraTo = currentEnv;
        currentEnv = { ...cameraFrom };
        ui.show_title_card('THE MONOLITH', 'PEARL WAVE', INTRO_DURATION);
    }
    update_sculpture(boss);
}
function sync_path_mask() {
    arenaMask.fill(0);
    for (const [j, cell] of windingPath.cells.entries()) {
        const solid = j > windingPath.collapsedIdx && j <= windingPath.headIdx;
        arenaMask[cell.idx] = Number(solid);
        arena.cells[cell.idx].cellType = solid ? CellType.Floor : CellType.Void;
    }
}
const PATH_LOOKAHEAD = 8;
function prepare_path() {
    const path = windingPath;
    let gx = 10, gz = 2;
    const addCell = () => {
        const idx = tile(gx,gz);
        path.cells.push({ gx, gz, idx });
        path.cellSet.add(idx);
    };
    addCell();
    for (const [dx,dz,steps] of [[0,1,3],[1,0,4],[0,1,3],[-1,0,6],[0,1,4],[1,0,3],[0,1,7]]) {
        for (let j = 0; j < steps; j++) { gx += dx; gz += dz; addCell(); }
    }
    Object.assign(path, { active:true, headIdx:PATH_LOOKAHEAD, nextTargetIdx:1, goalIdx:path.cells.length-1, gateIdx:15 });
    path.gate = { idx:path.gateIdx, cellIdx:path.cells[path.gateIdx].idx, active:true, shattered:false };
    player.place(10,2,true);
    sync_path_mask();
}
function shatter_gate() {
    const gate = windingPath.gate;
    if (!gate?.active) return;
    const cell = arena.cells[gate.cellIdx];
    gate.shattered = true;
    gate.active = false;
    heal();
    player.shatters++;
    player.combo += 3;
    player.bestCombo = max(player.bestCombo, player.combo);
    burst('gate', cell.currentPos, 16);
    audio.play_shatter();
    feedback('shatter');
    banner('GATE SHATTERED', '+1 HP');
}
function prepare_living_bridge() {
    const b = livingBridge;
    b.active = true;
    arenaMask.fill(0);
    for (let z = b.startZ; z <= b.goalZ; z++) {
        for (let x = b.leftX; x <= b.rightX; x++) {
            if (x !== b.leftX && x !== b.rightX && !b.crossRows.includes(z)) continue;
            const idx = tile(x,z);
            b.cellSet.add(idx);
            arenaMask[idx] = 1;
        }
    }
    player.place(b.leftX,b.startZ,true);
    b.bloomedCells.add(heroTile());
}
function spawn_blocker(beat) {
    const b = livingBridge;
    for (const ahead of [3,2,4]) {
        const gz = player.gridZ + ahead;
        if (gz >= b.goalZ || b.crossRows.includes(gz) || b.blockers.some(p => p.gz === gz)) continue;
        // All drops between two crossovers share a lane. The other ribbon stays passable.
        const section = b.crossRows.findIndex(z => z > gz) - 1;
        const gx = section % 2 ? b.rightX : b.leftX;
        const t = rhythm.beats[beat];
        const p = falling_pillar('blocker', gx, gz, t, future_beat(3,t));
        b.blockers.push(p);
        arena.cells[p.idx].cellType = CellType.DangerZone;
        break;
    }
}
function resolve_blockers(t) {
    for (const p of livingBridge.blockers) {
        if (p.resolved || t < p.slamTime) continue;
        p.resolved = true;
        p.resolvedTime = p.slamTime;
        audio.play_slam();
        ripple('slam',p.gx-11,p.gz-11,p.slamTime);
        if (heroTile() === p.idx) rescue_living_bridge();
    }
}
function traversal_damage() {
    const t = audio.music_time();
    player.iframesUntil = t;
    player.take_damage(t);
}
function rescue_living_bridge(blockedLane) {
    const b = livingBridge, z = player.gridZ;
    const blocked = b.blockers.find(p => p.gz === z)?.gx ?? blockedLane;
    let lane = abs(player.gridX-b.leftX) <= abs(player.gridX-b.rightX) ? b.leftX : b.rightX;
    if (blocked !== undefined) lane = blocked === b.leftX ? b.rightX : b.leftX;
    traversal_damage();
    player.place(lane,z,true);
    b.bloomedCells.add(heroTile());
}
function bridge_step(move) {
    const b = livingBridge, x = player.gridX+move[0], z = player.gridZ+move[1];
    const blocker = b.blockers.find(p => p.idx === tile(x,z) && p.resolved);
    if (!walkable(x,z) || blocker) {
        rescue_living_bridge(blocker?.gx);
        return false;
    }
    player.place(x,z);
    b.bloomedCells.add(heroTile());
    b.progress = saturate((z-b.startZ)/(b.goalZ-b.startZ));
    if (z === b.goalZ) finish_transition();
    return true;
}
function prepare_clouds() {
    arenaMask.fill(0);
    const centers = [[5,3],[15,4],[6,8],[16,9],[6,13],[15,15],[10,18]];
    cloudHop.active = true;
    centers.forEach(([cx,cz],id) => {
        const cells = new Set(), bridgeCells = new Set();
        for (let x=cx-1; x<=cx+1; x++) for (let z=cz-1; z<=cz+1; z++) cells.add(tile(x,z));
        const next = centers[id+1];
        const dx = next ? Math.sign(next[0]-cx) : 0, dz = next ? 0 : 1;
        for (const step of [2,3]) bridgeCells.add(tile(cx+dx*step,cz+dz*step));
        for (const i of bridgeCells) cells.add(i);
        for (const i of cells) arenaMask[i] = 1;
        const launchCell = tile(cx+3*dx,cz+3*dz), entryCell = tile(cx,cz);
        const strikeCells = [tile(cx+dx,cz+dz)];
        cloudHop.islands.push({ id,cx,cz,y:.8+id*.7,cells,bridgeCells,entryCell,launchCell,jumpCell:launchCell,strikeCells });
    });
    cloudHop.goalCell = cloudHop.islands[6].launchCell;
    cloudHop.islands[6].goalCell = cloudHop.goalCell;
    player.place(...centers[0],true);
    warn_cloud_strike(audio.music_time());
}
function warn_cloud_strike(t) {
    const island = cloudHop.islands[cloudHop.activeIsland];
    if (!island.strikeCells.length || cloudHop.strike || cloudHop.vault) return;
    const idx = island.strikeCells[0];
    cloudHop.strike = { idx, islandId:island.id, spawnTime:t, slamTime:future_beat(3,t) };
    arena.cells[idx].cellType = CellType.DangerZone;
}
function clear_cloud_strike() {
    if (cloudHop.strike) arena.cells[cloudHop.strike.idx].cellType = CellType.Floor;
    cloudHop.strike = null;
}
function resolve_cloud_strike(t) {
    const strike = cloudHop.strike;
    if (!strike || t < strike.slamTime) return;
    const {gx,gz} = point(strike.idx);
    ripple('strike',gx-11,gz-11,strike.slamTime);
    arena.cells[strike.idx].lastStrike = strike.slamTime;
    audio.play_slam();
    if (heroTile() === strike.idx) rescue_cloud();
    clear_cloud_strike();
}
function begin_transition() {
    clear_transition();
    const [kind,name,duration] = transitions[levelIndex];
    subMode = kind;
    Object.assign(worldTransition,{active:true,kind,name,duration,fromStage:levelIndex,toStage:levelIndex+1});
    cameraFrom = currentEnv;
    cameraTo = new MonolithStage(STAGES[levelIndex+1],boss).get_env_settings();
    currentEnv = { ...cameraFrom };
    ui.titleTime = 0;
    banner(name, ['FOLLOW THE GOLDEN CUBES','STRIKE THE AERIAL RINGS','CROSS THE TWO RIBBONS','REACH THE SEVENTH TERRACE'][levelIndex],2);
    change_track(worldTransition.toStage);
    if (kind === 'Path') prepare_path();
    if (kind === 'LivingBridge') prepare_living_bridge();
    if (kind === 'CloudHop') prepare_clouds();
    if (kind === 'Spiral') {
        const entry = audio.music_time();
        spiralCutscene.active = true;
        for (const [i, steps] of [3,6,9,12,14].entries()) {
            const hitTime = future_beat(steps,entry) - entry;
            spiralCutscene.rings.push({ beat:steps, hitTime, spawnTime:max(0,hitTime-1.1+i*.09), hit:false, result:'' });
        }
    }
    if (kind !== 'Spiral') {
        for (let i=0; i<arenaMask.length; i++) {
            if (arena.cells[i].cellType !== CellType.DangerZone) arena.cells[i].cellType = arenaMask[i] ? CellType.Floor : CellType.Void;
        }
    }
}
function finish_transition() {
    const dest = worldTransition.toStage;
    worldTransition.progress = 1;
    worldTransition.active = windingPath.active = spiralCutscene.active = livingBridge.active = cloudHop.active = false;
    cutsceneBars = 0;
    if (subMode !== 'Spiral') heal();
    enter_stage(dest,false);
}
function reach_path_cell(j) {
    const path = windingPath, cell = path.cells[j];
    player.place(cell.gx,cell.gz);
    path.nextTargetIdx = min(path.goalIdx,j+1);
    path.headIdx = min(path.goalIdx,j+PATH_LOOKAHEAD);
    path.progress = max(path.progress,j/path.goalIdx);
    sync_path_mask();
    if (j === path.goalIdx) finish_transition();
}
function rescue_path() {
    traversal_damage();
    const path = windingPath;
    if (!player.is_dead()) {
        const safe = clamp(path.nextTargetIdx-1, path.collapsedIdx+1, path.goalIdx-1);
        reach_path_cell(safe);
        player.place(path.cells[safe].gx,path.cells[safe].gz,true);
    }
}
function path_step(move) {
    const x = player.gridX+move[0], z = player.gridZ+move[1];
    if (!walkable(x,z)) {
        rescue_path();
        return false;
    }
    const dest = tile(x,z);
    if (dest === windingPath.gate.cellIdx) shatter_gate();
    reach_path_cell(windingPath.cells.findIndex(cell => cell.idx === dest));
    return true;
}
function rescue_cloud() {
    traversal_damage();
    const island = cloudHop.islands[cloudHop.activeIsland];
    player.place(island.cx,island.cz,true);
}
function cloud_vault(superVault) {
    const h = cloudHop, island = h.islands[h.activeIsland], dest = h.islands[h.activeIsland+1];
    if (!dest || heroTile() !== island.launchCell) return;
    if (!h.vault) {
        clear_cloud_strike();
        h.vault = { start:runElapsed, duration:.38, from:float3(player.gridX-11,island.y+.85,player.gridZ-11),
            to:float3(dest.cx-11,dest.y+.85,dest.cz-11), superVault:false };
    }
    if (superVault && !h.vault.superVault) {
        h.vault.superVault = true;
        player.combo += 2;
        player.bestCombo = max(player.bestCombo, player.combo);
        burst('gate',h.vault.from,12);
        audio.play_perfect();
        banner('SUPER VAULT','+2 COMBO');
    }
}
function cloud_step(move, strike) {
    const h = cloudHop, island = h.islands[h.activeIsland];
    const x = player.gridX+move[0], z = player.gridZ+move[1], idx = tile(x,z);
    if (!walkable(x,z) || !island.cells.has(idx)) { rescue_cloud(); return false; }
    player.place(x,z);
    if (idx === h.goalCell) { h.progress = 1; finish_transition(); }
    else if (idx === island.launchCell) cloud_vault(true);
    return true;
}
function cinematic_bars(p) { return smoothstep(saturate(min(p,1-p)*6)); }
function blend_camera(p) {
    const u = smoothstep(p);
    for (const key of ['cameraYaw','cameraDistance','cameraHeight','cameraFov','cameraLookAt','lightColor','lightDirection'])
        currentEnv[key] = lerp(cameraFrom[key],cameraTo[key],u);
}
function update_transition(dt,move,strike) {
    const w = worldTransition;
    w.timer = w.duration ? timer(w.timer,dt,w.duration) : w.timer+dt;
    transitionTimer = w.timer;
    const t = audio.music_time();
    if (subMode === 'Spiral') {
        w.progress = saturate(w.timer/w.duration);
        cutsceneBars = cinematic_bars(w.progress);
        while (rhythm.check_beat(t)) { /* Keep the same live chart through the ascent. */ }
        spiralCutscene.timer = w.timer;
        for (const r of spiralCutscene.rings) {
            if (r.result) continue;
            if ((move || strike) && abs(w.timer-r.hitTime) <= .24) {
                r.hit = true;
                r.result = 'perfect';
                spiralCutscene.hitsCount++;
                player.perfects++;
                player.hit(t);
                heal();
                hitstopTimer = max(hitstopTimer,.04);
                add_trauma(.35);
                burst('gate',float3(player.currentPos.x,player.currentPos.y+6.4*sin(PI*w.progress),player.currentPos.z),12);
                feedback('perfect');
                banner('PERFECT','+1 HP');
                audio.play_perfect();
            } else if (w.timer > r.hitTime+.24) r.result = 'miss';
        }
        if (w.progress === 1) finish_transition();
        return;
    }
    if (cloudHop.vault && runElapsed >= cloudHop.vault.start + cloudHop.vault.duration) {
        const island = cloudHop.islands[++cloudHop.activeIsland];
        player.place(island.cx,island.cz,true);
        cloudHop.vault = null;
        cloudHop.progress = island.id/cloudHop.islands.length;
        warn_cloud_strike(t);
    }
    if (strike && subMode === 'Path' && windingPath.gate.active) {
        const idx = heroTile(), gate = windingPath.gate;
        if (idx === gate.cellIdx || idx === windingPath.cells[gate.idx-1].idx) shatter_gate();
    }
    if (strike && subMode === 'CloudHop') cloud_vault(true);
    if (move && !cloudHop.vault) {
        if (rhythm.consume_hit(t)) {
            const stepped = subMode === 'Path' ? path_step(move) :
                subMode === 'LivingBridge' ? bridge_step(move) : cloud_step(move,strike);
            if (stepped) { player.hit(t); audio.play_hit(); }
        } else player.miss();
        if (!w.active || player.is_dead()) return;
    }
    while (rhythm.check_beat(t)) {
        const beat = rhythm.currentBeatIndex-1;
        if (subMode === 'LivingBridge' && beat % 4 === 0) spawn_blocker(beat);
        if (subMode === 'CloudHop' && beat % 6 === 0) warn_cloud_strike(t);
        if (subMode === 'Path' && ++pathBeats >= 6 && pathBeats % 2 === 0) {
            const path = windingPath, limit = path.gate.active ? path.gateIdx-2 : path.goalIdx-2;
            path.collapsedIdx = min(limit,max(path.collapsedIdx+1,path.nextTargetIdx-3));
            sync_path_mask();
            if (!arenaMask[heroTile()]) rescue_path();
        }
    }
    if (subMode === 'LivingBridge') resolve_blockers(t);
    if (subMode === 'CloudHop') resolve_cloud_strike(t);
    const target = subMode === 'Path' ? windingPath.progress :
        subMode === 'LivingBridge' ? livingBridge.progress : cloudHop.progress;
    w.progress = lerp(w.progress,target,1-exp(-10*dt));
}
function future_beat(steps,t) {
    const beats = rhythm.beats;
    let i = rhythm.currentBeatIndex;
    while (i < beats.length && beats[i] <= t) i++;
    const target = i + steps - 1;
    if (target < beats.length) return beats[target];
    const first = beats.findIndex(beat => beat >= audio.musicLoopStart);
    return audio.musicLength + beats[first + target - beats.length] - audio.musicLoopStart;
}
function begin_finisher() {
    const startTime = audio.music_time(), hitTime = future_beat(3,startTime);
    Object.assign(finisher,{active:true,startTime,hitTime,duration:hitTime-startTime,progress:0,strikes:0,misses:0,
        deadline:future_beat(8,startTime)});
    subMode = 'Finisher';
    banner('THE FINAL RESONANCE','STEP ON THE BEAT!',5);
}
function begin_finale() {
    boss.health = 0;
    finaleOrigin = { ...boss.get_position() };
    subMode = 'Finale';
    finisher.active = false;
    finisher.progress = 1;
    finaleTimer = 0;
    cutsceneBars = 1;
    add_trauma(1);
    change_track(4,0,true);
    banner('THE MONOLITH','UNBOUND',FINALE_DURATION);
}
function update_finisher(t, pressed) {
    while (rhythm.check_beat(t)) { /* The approach frame uses the same chart clock as the HUD. */ }
    finisher.progress = saturate((t-finisher.startTime)/finisher.duration);
    if (pressed && t >= finisher.hitTime-HIT_WINDOW_PRE && t <= finisher.hitTime+HIT_WINDOW_POST) {
        finisher.strikes++;
        player.hit(t);
        player.perfects++;
        feedback('perfect');
        audio.play_perfect();
        hitstopTimer = max(hitstopTimer,.04);
        begin_finale();
    } else if (t > finisher.hitTime+HIT_WINDOW_POST || t >= finisher.deadline) {
        finisher.misses++;
        if (finisher.misses >= 2 || t >= finisher.deadline) begin_finale();
        else {
            finisher.startTime = t;
            finisher.hitTime = future_beat(3,t);
            finisher.duration = finisher.hitTime-t;
            finisher.progress = 0;
        }
    }
}


function update_floor(t) {
    const w = worldTransition, p = smoothstep(w.progress);
    for (let i=0; i<arena.cells.length; i++) {
        const {gx,gz} = point(i), cell = arena.cells[i], pos = cell.targetPos;
        pos.x = gx-11;
        pos.z = gz-11;
        let y = stageHeight(levelIndex,gx,gz,runElapsed);
        if (w.active) {
            const blend = subMode === 'LivingBridge' ? smoothstep(saturate(1.7*livingBridge.progress-.7*gz/21)) : p;
            y = lerp(y,stageHeight(w.toStage,gx,gz,runElapsed),blend);
            if (subMode === 'LivingBridge') y = arenaMask[i] ? .65 + .2*blend : y - 5*(1-blend);
            if (subMode === 'Path') y = arenaMask[i] ? .85 : y - 6*sin(PI*saturate(w.timer/.55)*.5)*(1-p);
            if (subMode === 'CloudHop') y = cloudHop.islands.find(island => island.cells.has(i))?.y ?? -5;
            if (subMode === 'Spiral') {
                const mid = sin(PI*p)**2, a = i/484*PI*8+p*PI, r = 3+7*i/484;
                pos.x = lerp(pos.x,r*cos(a),mid);
                pos.z = lerp(pos.z,r*sin(a),mid);
                y += mid*(2+9*i/484);
            }
        } else if (subMode === 'Battle') y += boss.get_tile_lift(i,t).lift;
        pos.y = y;
    }
}
function go_to_main_menu() {
    boss?.destroy_self();
    boss = null;
    levelIndex = runElapsed = 0;
    state = GameState.Menu;
    subMode = 'Menu';
    reset_cinematics();
    currentLevel = menuLevel;
    currentEnv = menuLevel.get_env_settings();
    arenaMask.fill(1);
    arena.reset_grid_state(menuLevel.get_floor_color());
    menuLevel.on_init(arena);
    menuLevel.lastZoneId = menuLevel.cooldownUntil = -1;
    player.reset();
    player.reset_stats();
    player.place(11,4,true);
    rhythm.init_beats([]);
    audio.play_music(menuLevel.get_music_path(),.4,menuLevel.get_music_length());
    ui.show_main_menu();
    ui.update_hud(player,0,5,0,0);
}
function handle_ui_action(action) {
    switch (action) {
        case UIAction.StartGame:
        case UIAction.Restart: start_battle(0,true); break;
        case UIAction.RetryAct:
            if (boss) start_battle(levelIndex,false);
            break;
        case UIAction.Resume:
            if (state === GameState.Paused) {
                state = GameState.Playing;
                audio.pause_music(false);
                ui.show_hud();
            }
            break;
        case UIAction.Quit: go_to_main_menu(); break;
        case UIAction.OpenSettings: ui.show_settings(); break;
        case UIAction.CloseSettings: ui.hide_settings(); break;
        case UIAction.ToggleMusicMode: {
            musicMode = musicMode === 'suite' ? 'single' : 'suite';
            if ((state === GameState.Playing || state === GameState.Paused) && subMode !== 'Finale' &&
                change_track(worldTransition.active ? worldTransition.toStage : levelIndex)) {
                if (state === GameState.Paused) audio.pause_music(true);
                if (subMode === 'Battle') {
                    boss.clear_hazards();
                    nextNodeBeat = rhythm.currentBeatIndex;
                } else if (subMode === 'Finisher') begin_finisher();
            }
            break;
        }
        case UIAction.MusicVolUp: audio.set_music_volume(audio.musicVolume+.1); break;
        case UIAction.MusicVolDown: audio.set_music_volume(audio.musicVolume-.1); break;
        case UIAction.SfxVolUp: audio.set_sfx_volume(audio.sfxVolume+.1); audio.play_hit(); break;
        case UIAction.SfxVolDown: audio.set_sfx_volume(audio.sfxVolume-.1); audio.play_hit(); break;
    }
}
function update_menu(move,t) {
    if (move && !ui.settings) {
        player.place(clamp(player.gridX+move[0],0,21),clamp(player.gridZ+move[1],0,21));
        audio.play_hit();
    }
    menuLevel.playerGridX = player.gridX;
    menuLevel.playerGridZ = player.gridZ;
    if (!ui.settings) {
        const action = menuLevel.consume_action();
        const commands = [0,UIAction.StartGame,UIAction.MusicVolUp,UIAction.MusicVolDown,UIAction.SfxVolUp,UIAction.SfxVolDown];
        handle_ui_action(commands[action]);
    }
    if (state !== GameState.Menu) return;
    menuLevel.set_volume_indicators(audio.musicVolume,audio.sfxVolume);
    menuLevel.on_update_logic(t,.5,0,arena);
    ui.update_menu_labels(virtualCamera,t,menuLevel.active_zone_kind());
}
function wrap_chart() {
    const span = audio.musicLength-audio.musicLoopStart;
    rhythm.seek_to_time(audio.musicLoopStart);
    player.lastStepBeat = player.lastActionBeat = player.lastNodeBeat = rhythm.lastConsumedBeat;
    nextNodeBeat = rhythm.currentBeatIndex;
    for (const key of ['iframesUntil','hitFlashUntil','damageFlashUntil']) player[key] -= span;
    arena.damageFlashUntil -= span;
    for (const cell of arena.cells) cell.lastStrike -= span;
    if (boss) {
        boss.hitFlashUntil -= span;
        for (const change of boss.phaseChanges) change.at -= span;
        for (const impact of boss.pendingImpacts) impact.at -= span;
        boss.pendingAttacks.length = boss.tectonicSlabs.length = 0;
        if (subMode === 'Battle') {
            for (const cell of arena.cells) if (cell.cellType === CellType.DangerZone) cell.cellType = CellType.Floor;
        }
    }
    for (const n of resonanceNodes) {
        n.spawnTime -= span; n.targetTime -= span; n.expireTime -= span; n.resolvedTime -= span;
        n.lastPulse -= rhythm.beats.length;
    }
    shift_spectacle_clock(-span);
    for (const b of bolts) b.startTime -= span;
    if (finisher.active) {
        finisher.startTime -= span; finisher.hitTime -= span; finisher.deadline -= span;
    }
}
function on_initialize() {
    audio?.stop_music();
    arena ??= new GridManager();
    if (!arena.cells.length) arena.init_grid(GRID_SIZE,1);
    musicMode = 'suite';
    audio = new AudioManager();
    audio.init();
    rhythm = new RhythmDirector();
    player ??= new PlayerCube();
    ui = new UIManager();
    menuLevel = new Level_Menu();
    ui_pendingAction = UIAction.None;
    go_to_main_menu();
}
function on_update() {
    const dt = get_delta_time(), action = ui_pendingAction;
    ui_pendingAction = UIAction.None;
    handle_ui_action(action);
    if (hostKeys.includes(1)) {
        if (state === GameState.Playing) {
            state = GameState.Paused;
            audio.pause_music(true);
            ui.show_pause();
        } else if (state === GameState.Paused) handle_ui_action(UIAction.Resume);
    }
    if (state === GameState.Paused) return;
    if (audio.update_music_loop()) wrap_chart();
    const t = audio.music_time(), move = moveInputs.get(hostKeys.find(k => moveInputs.has(k)));
    const strike = hostKeys.includes(57) || hostKeys.includes(18);
    decay_spectacle(dt, t);
    if (state === GameState.Menu) update_menu(move,t);
    else if (state === GameState.Playing) {
        runElapsed += dt;
        if (subMode === 'Intro') {
            introTimer = timer(introTimer,dt,INTRO_DURATION);
            cutsceneBars = cinematic_bars(introTimer/INTRO_DURATION);
            while (rhythm.check_beat(t)) { /* Keep time through the assembly. */ }
            if (introTimer === INTRO_DURATION) {
                subMode = 'Battle';
                currentEnv = cameraTo;
                nextNodeBeat = rhythm.currentBeatIndex;
                ui.show_title_card(STAGES[0].world,STAGES[0].form,1.8);
            }
        } else if (subMode === 'Battle') update_combat(t,move,strike);
        else if (worldTransition.active) update_transition(dt,move,strike);
        else if (subMode === 'Finisher') update_finisher(t,move || strike);
        else if (subMode === 'Finale') {
            finaleTimer = timer(finaleTimer,dt,FINALE_DURATION);
            if (finaleTimer === FINALE_DURATION) {
                state = GameState.Victory;
                ui.show_victory();
            }
        }
        const now = audio.music_time();
        boss.update(dt,now);
        update_floor(now);
        ui.update_hud(player,levelIndex,5,subMode === 'Finale' ? 0 : rhythm.get_beat_highlight(now),0);
        if (player.is_dead()) {
            state = GameState.GameOver;
            audio.stop_music(.4);
            ui.show_game_over();
        }
    } else return;
    if (subMode === 'Intro') blend_camera(introTimer/INTRO_DURATION);
    else if (worldTransition.active) blend_camera(worldTransition.progress);
    const env = currentEnv, arc = worldTransition.active ? sin(PI*worldTransition.progress) : 0;
    const yaw = env.cameraYaw + (subMode === 'Finale' ? finaleTimer*.12 : 0);
    set_3d_camera_look(float3(env.cameraDistance*sin(yaw),env.cameraHeight+arc*2,-env.cameraDistance*cos(yaw)),env.cameraLookAt);
    set_3d_camera_fov_degrees(env.cameraFov - 2.8 * cameraPunch);
    set_light_color(env.lightColor);
    set_light_direction(normalize(env.lightDirection));
    if (!hitstopTimer) {
        arena.update_visuals(dt);
        player.update(dt,audio.music_time());
    }
    ui.update_title_card(dt);
}
export { on_initialize, on_update, state, GameState, UIAction, arena, audio, currentEnv, currentLevel,
    currentTransitionStyle, levelIndex, player, rhythm, ui, walls, decorations, transitionPhase, transitionTimer,
    STAGES, ACTS, Boss_Monolith, boss, HIT_WINDOW_PRE, HIT_WINDOW_POST, subMode, introTimer, INTRO_DURATION,
    worldTransition, windingPath, spiralCutscene, cloudHop, finisher, finaleTimer, FINALE_DURATION, finaleOrigin,
    resonanceNodes, shockwaves as breachWaves, shockwaves, bolts, arenaMask, eventBanner, timingFeedback, runElapsed, cameraShake, cutsceneBars,
    hitstopTimer, cameraPunch, cameraTrauma, playerHurtFlash, bossHitPulse,
    impactBursts, floorRipples, fallingPillars, livingBridge, musicMode,
    can_parry, near_node, make_chrome_beats, make_end_beats, make_clockwork_beats, make_animus2_beats, make_animus_beats };
export function choose(action) { ui_pendingAction = action; }
