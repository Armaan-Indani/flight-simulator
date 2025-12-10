// --- CONFIGURATION ---
const COLORS = {
    sky: 0x87CEEB,
    ground: 0x2a4d2a,
    fog: 0xaaccff,
    planeMain: 0xffffff,
    planeSecondary: 0xcc0000,
    glass: 0x223344,
    explosion: 0xffaa00
};

const GAME_CONFIG = {
    maxSpeed: 5.0,
    minSpeed: 0.8, // Stall speed
    acceleration: 0.02,
    liftFactor: 0.03,
    gravity: 0.015,
    turnSpeed: 0.03,
    rollSpeed: 0.04,
    pitchSpeed: 0.03,
    mapChunkSize: 2000,
    renderDistance: 4000
};

// --- STATE ---
let scene, camera, renderer;
let plane, propeller;
let terrain;
let simplex = new SimplexNoise();
let keys = {};
let clouds = [];
let bullets = [];
let bombs = [];
let targets = [];
let explosions = [];
let score = 0;
let isCrashed = false;
let lastShotTime = 0;

// Physics State
let speed = 0;
let throttle = 0; // 0 to 1
let lift = 0;
let landingGearDown = true;
let cameraMode = 0; // 0: Chase, 1: Cockpit, 2: Free
let frameCount = 0;

// Helper vectors to reduce GC
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
const tmpQuaternion = new THREE.Quaternion();
const upVector = new THREE.Vector3(0, 1, 0);

function init() {
    // Scene Setup
    scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.sky);
    scene.fog = new THREE.Fog(COLORS.fog, 100, GAME_CONFIG.renderDistance);

    // Camera
    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 10000);
    
    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('canvas-container').appendChild(renderer.domElement);

    // Lights
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(100, 500, 100);
    dirLight.castShadow = true;
    dirLight.shadow.camera.top = 500;
    dirLight.shadow.camera.bottom = -500;
    dirLight.shadow.camera.left = -500;
    dirLight.shadow.camera.right = 500;
    dirLight.shadow.camera.near = 0.1;
    dirLight.shadow.camera.far = 1000;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    scene.add(dirLight);

    createPlane();
    createTerrain();
    createClouds(100);
    createTargets(30);
    
    // Listeners
    window.addEventListener('resize', onWindowResize, false);
    window.addEventListener('keydown', (e) => keys[e.code] = true);
    window.addEventListener('keyup', (e) => handleKeyUp(e));

    // Initial Position
    plane.position.set(0, 200, 0); // Start mid-air
    speed = 2.0; // Start with some speed
    throttle = 0.6;

    document.getElementById('loading').style.display = 'none';
    animate();
}

// --- AIRCRAFT CONSTRUCTION ---
function createPlane() {
    plane = new THREE.Group();
    
    // Materials
    const bodyMat = new THREE.MeshStandardMaterial({ color: COLORS.planeMain, roughness: 0.4 });
    const redMat = new THREE.MeshStandardMaterial({ color: COLORS.planeSecondary, roughness: 0.4 });
    const glassMat = new THREE.MeshStandardMaterial({ color: COLORS.glass, roughness: 0.1, metalness: 0.8 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x333333 });

    // Fuselage
    const fuselageGeom = new THREE.CylinderGeometry(1, 0.5, 12, 12);
    fuselageGeom.rotateZ(Math.PI / 2);
    const fuselage = new THREE.Mesh(fuselageGeom, bodyMat);
    fuselage.castShadow = true;
    plane.add(fuselage);

    // Cockpit
    const cockpitGeom = new THREE.BoxGeometry(3, 1.2, 2);
    const cockpit = new THREE.Mesh(cockpitGeom, glassMat);
    cockpit.position.set(1, 0.8, 0);
    cockpit.castShadow = true;
    plane.add(cockpit);

    // Wings
    const wingGeom = new THREE.BoxGeometry(3, 0.2, 14);
    const wings = new THREE.Mesh(wingGeom, redMat);
    wings.position.set(1, -0.2, 0);
    wings.castShadow = true;
    plane.add(wings);

    // Tail
    const tailGeom = new THREE.BoxGeometry(2, 0.2, 5);
    const tail = new THREE.Mesh(tailGeom, redMat);
    tail.position.set(-4.5, 0.5, 0);
    tail.castShadow = true;
    plane.add(tail);

    const rudderGeom = new THREE.BoxGeometry(1.5, 2, 0.2);
    const rudder = new THREE.Mesh(rudderGeom, redMat);
    rudder.position.set(-4.5, 1, 0);
    rudder.castShadow = true;
    plane.add(rudder);

    // Propeller
    const noseGeom = new THREE.ConeGeometry(1, 2, 12);
    noseGeom.rotateZ(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeom, darkMat);
    nose.position.set(6.5, 0, 0);
    plane.add(nose);

    propeller = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6, 0.5), darkMat);
    propeller.position.set(6.6, 0, 0);
    plane.add(propeller);

    // Landing Gear (Simple)
    plane.userData.gear = [];
    const wheelGeom = new THREE.CylinderGeometry(0.4, 0.4, 0.2, 8);
    wheelGeom.rotateX(Math.PI / 2);
    
    const createWheel = (x, y, z) => {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2), darkMat);
        strut.position.set(x, y + 0.5, z);
        const wheel = new THREE.Mesh(wheelGeom, darkMat);
        wheel.position.set(x, y, z);
        const group = new THREE.Group();
        group.add(strut);
        group.add(wheel);
        return group;
    };

    const w1 = createWheel(1.5, -1.5, 2);
    const w2 = createWheel(1.5, -1.5, -2);
    const w3 = createWheel(-3, -1, 0); // Tail wheel
    
    plane.add(w1, w2, w3);
    plane.userData.gear.push(w1, w2, w3);

    scene.add(plane);
}

// --- TERRAIN GENERATION ---
function getTerrainHeight(x, z) {
    const scale = 0.002;
    const noise = simplex.noise2D(x * scale, z * scale);
    return Math.max(0, noise * 300);
}

function createTerrain() {
    // We create a large plane and displace vertices
    const geometry = new THREE.PlaneGeometry(10000, 10000, 128, 128);
    geometry.rotateX(-Math.PI / 2);

    const posAttribute = geometry.attributes.position;
    const vertex = new THREE.Vector3();
    
    // Color attribute
    const colors = [];

    for (let i = 0; i < posAttribute.count; i++) {
        vertex.fromBufferAttribute(posAttribute, i);
        
        const height = getTerrainHeight(vertex.x, vertex.z);
        posAttribute.setY(i, height);

        // Coloring based on height
        if(height < 10) { // Water/Sand
            colors.push(0.1, 0.3, 0.6); // Blueish
        } else if (height < 120) { // Grass
            colors.push(0.1, 0.5 + Math.random()*0.1, 0.1); 
        } else if (height < 220) { // Rock
            colors.push(0.4, 0.4, 0.4);
        } else { // Snow
            colors.push(0.95, 0.95, 0.95);
        }
    }
    
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({ 
        vertexColors: true,
        roughness: 0.8,
        flatShading: true 
    });

    terrain = new THREE.Mesh(geometry, material);
    terrain.receiveShadow = true;
    scene.add(terrain);
}

// --- TARGETS ---
function createTargets(count) {
    const geo = new THREE.BoxGeometry(10, 30, 10);
    const mat = new THREE.MeshStandardMaterial({ color: 0xff0000 });

    for(let i = 0; i < count; i++) {
        const target = new THREE.Mesh(geo, mat);
        const x = (Math.random() - 0.5) * 4000;
        const z = (Math.random() - 0.5) * 4000;
        const y = getTerrainHeight(x, z);
        
        target.position.set(x, y + 15, z);
        target.castShadow = true;
        target.userData = { health: 100, active: true };
        
        scene.add(target);
        targets.push(target);
    }
}

// --- WEAPONS ---
function fireGun() {
    const now = Date.now();
    if (now - lastShotTime < 100) return; // Fire rate limit
    lastShotTime = now;

    // Changed geometry to be long along X axis (direction of travel)
    const geo = new THREE.BoxGeometry(2, 0.5, 0.5);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
    const bullet = new THREE.Mesh(geo, mat);

    // Start at plane position + offset
    bullet.position.copy(plane.position);
    bullet.quaternion.copy(plane.quaternion);
    
    // Move to nose (X axis is forward)
    bullet.translateX(6); 
    bullet.translateY(-0.5);
    
    // Velocity vector (X is forward)
    const vel = new THREE.Vector3(1, 0, 0);
    vel.applyQuaternion(plane.quaternion);
    vel.multiplyScalar(10 + speed); // Fast
    
    bullet.userData = { velocity: vel, life: 100 };
    scene.add(bullet);
    bullets.push(bullet);
}

function dropBomb() {
    const now = Date.now();
    if (now - lastShotTime < 500) return;
    lastShotTime = now;

    const geo = new THREE.SphereGeometry(1.5, 8, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222 });
    const bomb = new THREE.Mesh(geo, mat);

    bomb.position.copy(plane.position);
    bomb.translateY(-2);
    
    // Inherit plane velocity (X is forward)
    const vel = new THREE.Vector3(1, 0, 0);
    vel.applyQuaternion(plane.quaternion);
    vel.multiplyScalar(speed);
    
    bomb.userData = { velocity: vel, life: 300 };
    scene.add(bomb);
    bombs.push(bomb);
}

function createExplosion(pos, scale=1) {
    const geo = new THREE.SphereGeometry(5 * scale, 8, 8);
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.explosion, transparent: true, opacity: 1 });
    const exp = new THREE.Mesh(geo, mat);
    exp.position.copy(pos);
    exp.userData = { age: 0 };
    scene.add(exp);
    explosions.push(exp);
}

// --- CLOUDS ---
function createClouds(count) {
    const cloudGeo = new THREE.DodecahedronGeometry(1, 0);
    const cloudMat = new THREE.MeshStandardMaterial({ 
        color: 0xffffff, 
        transparent: true, 
        opacity: 0.8, 
        roughness: 0.1 
    });

    for(let i=0; i<count; i++) {
        const cloud = new THREE.Group();
        const parts = 3 + Math.random() * 5;
        
        for(let j=0; j<parts; j++) {
            const mesh = new THREE.Mesh(cloudGeo, cloudMat);
            mesh.position.set(
                (Math.random() - 0.5) * 30,
                (Math.random() - 0.5) * 10,
                (Math.random() - 0.5) * 20
            );
            mesh.scale.setScalar(10 + Math.random() * 20);
            cloud.add(mesh);
        }
        
        cloud.position.set(
            (Math.random() - 0.5) * 4000,
            400 + Math.random() * 400,
            (Math.random() - 0.5) * 4000
        );
        
        scene.add(cloud);
        clouds.push(cloud);
    }
}

// --- INPUT HANDLING ---
function handleKeyUp(e) {
    keys[e.code] = false;
    if (e.code === 'KeyC') toggleGear();
    if (e.code === 'KeyV') cycleCamera();
    if (e.code === 'KeyH') toggleHUD();
    if (e.code === 'KeyB') dropBomb();
}

function toggleGear() {
    landingGearDown = !landingGearDown;
    plane.userData.gear.forEach(g => g.visible = landingGearDown);
    document.getElementById('gear-status').innerText = landingGearDown ? "GEAR: DOWN" : "GEAR: UP";
    document.getElementById('gear-status').style.color = landingGearDown ? "#0ff" : "#f00";
}

function cycleCamera() {
    cameraMode = (cameraMode + 1) % 3;
}

function toggleHUD() {
    const ui = document.getElementById('ui-layer');
    ui.style.display = ui.style.display === 'none' ? 'block' : 'none';
}

// --- PHYSICS & UPDATE ---
function updatePhysics() {
    if (isCrashed) return;

    // Throttle Logic
    if (keys['ShiftLeft'] || keys['ShiftRight']) throttle = Math.min(1, throttle + 0.01);
    if (keys['ControlLeft'] || keys['ControlRight']) throttle = Math.max(0, throttle - 0.01);

    if (keys['Space']) fireGun();

    // Calculate target speed based on throttle + gravity assist
    let targetSpeed = throttle * GAME_CONFIG.maxSpeed;
    
    // Diving increases speed, climbing decreases it
    const pitchFactor = plane.rotation.z; // Simplified
    // Actually we need the vertical component of the forward vector
    plane.getWorldDirection(direction);
    const verticalDir = direction.y;
    
    targetSpeed -= verticalDir * 1.0; // Gravity affect
    
    // Smooth speed update (Inertia)
    speed = speed + (targetSpeed - speed) * GAME_CONFIG.acceleration;
    speed = Math.max(0, speed); // No backward flight logic for simple jet

    // Stall Logic
    const stalled = speed < GAME_CONFIG.minSpeed;
    const stallWarning = document.getElementById('stall-warning');
    stallWarning.style.display = stalled ? 'block' : 'none';

    // Controls effectiveness (less effective at low speed)
    const ctrlEffect = stalled ? 0.2 : 1.0;

    // Rotation Inputs
    if (keys['KeyW']) plane.rotateZ(GAME_CONFIG.pitchSpeed * ctrlEffect); // Pitch Down
    if (keys['KeyS']) plane.rotateZ(-GAME_CONFIG.pitchSpeed * ctrlEffect); // Pitch Up
    if (keys['KeyA']) plane.rotateX(GAME_CONFIG.rollSpeed * ctrlEffect); // Roll Left
    if (keys['KeyD']) plane.rotateX(-GAME_CONFIG.rollSpeed * ctrlEffect); // Roll Right
    if (keys['KeyQ']) plane.rotateY(GAME_CONFIG.turnSpeed * ctrlEffect * 0.5); // Yaw Left
    if (keys['KeyE']) plane.rotateY(-GAME_CONFIG.turnSpeed * ctrlEffect * 0.5); // Yaw Right
    
    // Auto-leveling (Bank stabilization)
    // This is a simplified logic to make flying easier
    if (!keys['KeyA'] && !keys['KeyD']) {
        plane.rotation.x *= 0.98;
    }

    // Movement
    // Move forward in the direction the plane is facing
    plane.translateX(speed);

    // Lift & Gravity
    // Simple lift formula: Lift is proportional to speed squared (roughly)
    // Gravity constant downward
    let gravityForce = GAME_CONFIG.gravity;
    
    // If we are banking (rolling), lift vector is tilted
    // For this arcade sim, we just assume plane flies where it points, 
    // but if speed is low, we drop Y.
    
    if (stalled) {
        plane.position.y -= 2.0; // Fall fast
        plane.rotation.z -= 0.01; // Nose dip
    }

    // Propeller Animation
    propeller.rotation.x += speed * 0.5;
    // Floor Collision (Updated with Terrain Height)
    const groundHeight = getTerrainHeight(plane.position.x, plane.position.z);
    if (plane.position.y < groundHeight + 2) {
        // Crash!
        createExplosion(plane.position, 5);
        plane.visible = false;
        isCrashed = true;
        document.getElementById('crash-msg').style.display = 'block';
    }
    
    // Infinite Terrain Illusion
    // Move terrain so it's always under the plane
    // This is a "Treadmill" approach.
    // To do this properly with noise, we'd regenerate. 
    // For this single file, we just wrap the plane position logic or move terrain.
    // Let's just ensure the terrain is large enough.
    // Or, simply clamp render to center? No, let's move clouds to wrap around.
    
    clouds.forEach(c => {
        const dist = c.position.distanceTo(plane.position);
        if (dist > 3000) {
            c.position.x = plane.position.x + (Math.random()-0.5)*4000;
            c.position.z = plane.position.z + (Math.random()-0.5)*4000;
        }
    });

    // --- WEAPON UPDATE ---
    
    // Bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.position.add(b.userData.velocity);
        b.userData.life--;
        
        // Check collision with targets
        let hit = false;
        for (let t = 0; t < targets.length; t++) {
            if (targets[t].userData.active && b.position.distanceTo(targets[t].position) < 15) {
                createExplosion(targets[t].position, 3);
                scene.remove(targets[t]);
                targets[t].userData.active = false;
                scene.remove(b);
                hit = true;
                score += 100;
                break;
            }
        }

        if (!hit) {
            // Ground collision
            const gh = getTerrainHeight(b.position.x, b.position.z);
            if (b.position.y < gh) {
                scene.remove(b);
                bullets.splice(i, 1);
                continue;
            }
            if (b.userData.life <= 0) {
                scene.remove(b);
                bullets.splice(i, 1);
            }
        } else {
            bullets.splice(i, 1);
        }
    }

    // Bombs
    for (let i = bombs.length - 1; i >= 0; i--) {
        const b = bombs[i];
        b.userData.velocity.y -= 0.05; // Gravity
        b.position.add(b.userData.velocity);
        
        // Ground collision
        const gh = getTerrainHeight(b.position.x, b.position.z);
        let hit = false;

        // Target collision (splash damage radius check simplified)
        for (let t = 0; t < targets.length; t++) {
            if (targets[t].userData.active && b.position.distanceTo(targets[t].position) < 40) {
                createExplosion(targets[t].position, 4);
                scene.remove(targets[t]);
                targets[t].userData.active = false;
                hit = true;
                score += 500;
            }
        }

        if (b.position.y < gh || hit) {
            createExplosion(b.position, 3);
            scene.remove(b);
            bombs.splice(i, 1);
        }
    }

    // Explosions
    for (let i = explosions.length - 1; i >= 0; i--) {
        const e = explosions[i];
        e.scale.multiplyScalar(1.1);
        e.material.opacity -= 0.05;
        if (e.material.opacity <= 0) {
            scene.remove(e);
            explosions.splice(i, 1);
        }
    }

    // Update HUD
    updateHUD();
}

function updateHUD() {
    document.getElementById('score-val').innerText = score;
    // Speed in Knots (fake multiplier)
    const knots = Math.floor(speed * 100);
    document.getElementById('speed-val').innerText = `SPEED: ${knots} kts`;
    document.getElementById('speed-bar').style.width = `${Math.min(100, (speed / GAME_CONFIG.maxSpeed) * 100)}%`;

    // Altitude
    const alt = Math.floor(plane.position.y * 10);
    document.getElementById('alt-val').innerText = `ALT: ${alt} ft`;
    document.getElementById('alt-bar').style.width = `${Math.min(100, (alt / 2000) * 100)}%`;

    // Throttle
    document.getElementById('thr-val').innerText = `THRUST: ${Math.floor(throttle * 100)}%`;
    document.getElementById('thr-bar').style.width = `${throttle * 100}%`;
}

function updateCamera() {
    if (cameraMode === 0) { // Chase Cam
        // Calculate desired camera position
        // Behind and above
        const relativeOffset = new THREE.Vector3(-30, 10, 0);
        
        // Apply plane rotation to offset
        const cameraOffset = relativeOffset.applyMatrix4(plane.matrixWorld);
        
        // Smoothly interpolate camera position
        camera.position.lerp(cameraOffset, 0.1);
        
        // Look at plane
        const lookAtPos = plane.position.clone();
        // Look slightly ahead of the plane
        lookAtPos.add(direction.clone().multiplyScalar(20));
        camera.lookAt(plane.position);
    } 
    else if (cameraMode === 1) { // Cockpit
        const offset = new THREE.Vector3(2, 1.5, 0);
        const cameraPos = offset.applyMatrix4(plane.matrixWorld);
        camera.position.copy(cameraPos);
        
        const lookAtPos = plane.position.clone().add(direction.clone().multiplyScalar(50));
        camera.lookAt(lookAtPos);
    }
    // Free cam doesn't update position automatically
}

function animate() {
    requestAnimationFrame(animate);
    updatePhysics();
    updateCamera();
    renderer.render(scene, camera);
    frameCount++;
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// Start
init();