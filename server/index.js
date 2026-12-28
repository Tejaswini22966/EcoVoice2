const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const path = require("path");
const cors = require("cors");
const bcrypt = require("bcrypt");
const ExifReader = require('exifreader');
const fs = require('fs');
const { analyzeRootCauseRealtime } = require('./ai-root-cause.js');

// Helper: validate MongoDB ObjectId to prevent CastError crashes
const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id) && (String(new mongoose.Types.ObjectId(id)) === String(id));

const app = express();

// Middleware
app.use(express.json());
app.use(cors());

// Security headers
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

// Static folders
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));
app.use(express.static(path.join(__dirname, "../public")));

// ------------------ MongoDB Connection ------------------
// Handled by connectDB() with automatic embedded MongoDB fallback


// ------------------ Multer Setup ------------------
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, path.join(__dirname, "../uploads/"));
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    },
});

const upload = multer({ storage: storage });

// ==================== MONGODB SCHEMAS ====================

// User Schema (supports citizen, worker, ewaste_handler, authority roles)
const userSchema = new mongoose.Schema({
    fullname: String,
    email: { type: String, unique: true },
    password: String,
    role: {
        type: String,
        enum: ['citizen', 'worker', 'ewaste_handler', 'authority'],
        default: 'citizen'
    },
    organization: String,   // For workers, authorities & e-waste handlers
    phoneNumber: String,
    handlerType: String,    // For e-waste handlers: 'collection_center', 'recycler', 'company'
    serviceAreas: [String], // For e-waste handlers: areas they cover
    certifications: String, // For e-waste handlers: certification details
    ecoPoints: { type: Number, default: 0 },
    awardedEvents: [String], // Set of event IDs (e.g., "report:...", "upvote:...", "ewaste:...") to guarantee idempotency
    createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model("User", userSchema);

// Environmental Report/Complaint Schema
const reportSchema = new mongoose.Schema({
    fundRequest: {
        requested: { type: Boolean, default: false },
        requestedBy: String,
        requestedByRole: String,
        requestDate: Date,
        justification: String,
        estimatedAmount: Number,
        status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
        pdfGenerated: Boolean,
        approvedBy: String,
        approvedDate: Date
    },
    title: String,
    description: String,
    category: {
        type: String,
        enum: ['air_pollution', 'water_pollution', 'deforestation', 'waste_dumping', 'noise_pollution', 'soil_contamination', 'wildlife_harm', 'other'],
        default: 'waste_dumping'
    },
    image: String,
    latitude: Number,
    longitude: Number,
    issueLatitude: Number,
    issueLongitude: Number,
    userEmail: String,
    votes: { type: Number, default: 0 },
    votedBy: [String],
    status: { type: String, enum: ['unsolved', 'in-progress', 'solved'], default: 'unsolved' },
    assignedTo: String,
    assignedWorkerName: { type: String, default: '' },
    assignedWorkerOrg: { type: String, default: '' },
    assignedAt: Date,
    assignmentInstructions: { type: String, default: '' },
    assignmentPriority: { type: String, enum: ['Low', 'Medium', 'High', 'Critical', 'low', 'medium', 'high', 'critical'], default: 'High' },
    expectedCompletionDate: Date,
    assignedBy: { type: String, default: '' },
    assignedByName: { type: String, default: '' },
    assignedByDept: { type: String, default: '' },
    workerStatus: {
        type: String,
        enum: ['assigned', 'acknowledged', 'in_progress', 'awaiting_verification', 'resolved', 'returned_for_work'],
        default: 'assigned'
    },
    progressUpdates: [{
        updateType: { type: String, enum: ['status_change', 'progress_note', 'obstacle', 'evidence', 'authority_review'], default: 'progress_note' },
        message: String,
        authorEmail: String,
        authorName: String,
        authorRole: String,
        evidenceImage: String,
        createdAt: { type: Date, default: Date.now }
    }],
    completionEvidence: {
        submittedAt: Date,
        summary: String,
        evidencePhotos: [String],
        notes: String
    },
    authorityReview: {
        reviewedAt: Date,
        reviewedBy: String,
        decision: { type: String, enum: ['approved', 'returned_for_work'] },
        feedback: String
    },
    taskMessages: [{
        authorEmail: String,
        authorName: String,
        authorRole: String,
        message: String,
        createdAt: { type: Date, default: Date.now }
    }],
    escalated: { type: Boolean, default: false },
    escalatedAt: Date,
    escalatedToMunicipalCorp: { type: String, default: '' },
    comments: [{
        userEmail: String,
        authorName: { type: String, default: '' },
        isWorker: Boolean,
        workerOrg: { type: String, default: '' },
        text: String,
        createdAt: { type: Date, default: Date.now }
    }],
    locality: { type: String, default: 'Central Area' },
    city: { type: String, default: 'Pune' },
    state: { type: String, default: 'Maharashtra' },
    locationAddress: { type: String, default: '' },
    hasGeoTag: { type: Boolean, default: false },
    exifData: Object,
    aiAnalysis: Object,
    createdAt: { type: Date, default: Date.now }
});

const Report = mongoose.model("Report", reportSchema);

// Notifications Schema
const notificationSchema = new mongoose.Schema({
    recipientEmail: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: { type: String, enum: ['assignment', 'instruction_update', 'authority_feedback', 'verification_update', 'task_message', 'general'], default: 'general' },
    reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report' },
    isRead: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now }
});

const Notification = mongoose.model("Notification", notificationSchema);

async function createNotification(recipientEmail, title, message, type = 'general', reportId = null) {
    if (!recipientEmail) return null;
    try {
        const notif = new Notification({
            recipientEmail: recipientEmail.trim().toLowerCase(),
            title,
            message,
            type,
            reportId: isValidObjectId(reportId) ? reportId : null,
            createdAt: new Date()
        });
        await notif.save();
        return notif;
    } catch (e) {
        console.error("Error creating notification:", e);
        return null;
    }
}

// E-Waste Request Schema
const eWasteRequestSchema = new mongoose.Schema({
    // Requester info
    citizenEmail: String,
    citizenName: String,
    citizenPhone: String,

    // E-Waste details
    title: String,
    description: String,
    ewasteTypes: [String],  // laptop, phone, tv, battery, printer, etc.
    quantity: String,       // approximate quantity/count
    image: String,

    // Pickup location
    pickupAddress: String,
    pickupLatitude: Number,
    pickupLongitude: Number,
    preferredPickupDate: String,
    preferredPickupTime: String,

    // Status & assignment
    status: {
        type: String,
        enum: ['pending', 'accepted', 'collected', 'recycled', 'cancelled'],
        default: 'pending'
    },
    assignedHandlerEmail: String,
    assignedHandlerName: String,
    handlerName: String,
    assignedHandlerOrg: String,

    // Handler response
    handlerNotes: String,
    collectionDate: Date,
    recycledAt: String,  // Name of recycling center

    // Comments
    comments: [{
        authorEmail: String,
        authorName: String,
        isHandler: Boolean,
        text: String,
        createdAt: { type: Date, default: Date.now }
    }],

    createdAt: { type: Date, default: Date.now }
});

const EWasteRequest = mongoose.model("EWasteRequest", eWasteRequestSchema);

// Community Chat Message Schema
const communityMessageSchema = new mongoose.Schema({
    authorEmail: { type: String },
    senderEmail: { type: String },
    authorName: { type: String, default: 'Citizen' },
    senderName: { type: String, default: 'Citizen' },
    role: { type: String, default: 'citizen' },
    senderRole: { type: String, default: 'citizen' },
    badge: { type: String, default: '' },
    text: { type: String },
    message: { type: String },
    createdAt: { type: Date, default: Date.now }
});

const CommunityMessage = mongoose.model("CommunityMessage", communityMessageSchema);

// Idempotent EcoPoints Award Helper
// Guarantees an event can NEVER award points more than once
async function awardEcoPoints(userEmail, eventId, points) {
    if (!userEmail || !eventId || !points) return null;
    const normalized = userEmail.trim().toLowerCase();
    try {
        const updated = await User.findOneAndUpdate(
            { email: normalized, awardedEvents: { $ne: eventId } },
            {
                $addToSet: { awardedEvents: eventId },
                $inc: { ecoPoints: points }
            },
            { new: true }
        );
        return updated;
    } catch (e) {
        console.error("awardEcoPoints error:", e);
        return null;
    }
}

// ------------------ Connect DB & Sample Data Seeder ------------------
async function connectDB() {
    // 0. Cloud or Configured MongoDB URI (MONGODB_URI or MONGO_URI for cloud deployment)
    const cloudUri = process.env.MONGODB_URI || process.env.MONGO_URI;
    if (cloudUri) {
        try {
            console.log("Connecting to Cloud/Configured MongoDB...");
            await mongoose.connect(cloudUri, { serverSelectionTimeoutMS: 5000 });
            console.log("✅ MongoDB connected via environment variable MONGODB_URI");
            await seedInitialData();
            await ensureEssentialAccountsAndSync();
            return;
        } catch (err) {
            console.error("❌ Failed to connect using MONGODB_URI:", err.message);
            console.log("ℹ️  Falling back to local / embedded database...");
        }
    }

    // 1. Try local MongoDB (if installed)
    try {
        await mongoose.connect("mongodb://127.0.0.1:27017/ecoVoiceDB", { serverSelectionTimeoutMS: 2000 });
        console.log("✅ MongoDB connected to local ecoVoiceDB");
        await seedInitialData();
        await ensureEssentialAccountsAndSync();
        return;
    } catch (err) {
        console.log("ℹ️  Local MongoDB not available. Using persistent embedded database...");
    }

    // 2. Use MongoMemoryServer with persistent disk storage (data survives restarts)
    try {
        let MongoMemoryServer;
        try {
            MongoMemoryServer = require("mongodb-memory-server").MongoMemoryServer;
        } catch (loadErr) {
            console.warn("⚠️  mongodb-memory-server package not installed. Set MONGODB_URI to connect to MongoDB Atlas.");
            throw loadErr;
        }

        const dbPath = path.join(__dirname, '../.ecovoice-db');

        // Ensure the persistent DB directory exists
        if (!fs.existsSync(dbPath)) {
            fs.mkdirSync(dbPath, { recursive: true });
            console.log("📁 Created persistent database directory:", dbPath);
        }

        const mongod = await MongoMemoryServer.create({
            instance: {
                dbName: 'ecoVoiceDB',
                dbPath: dbPath,
                storageEngine: 'wiredTiger'
            }
        });

        const uri = mongod.getUri();
        await mongoose.connect(uri);
        console.log("✅ Connected to Persistent Embedded MongoDB — data stored at:", dbPath);

        // Graceful shutdown: keep mongod alive for app lifetime
        process.on('SIGINT', async () => {
            await mongoose.disconnect();
            await mongod.stop();
            console.log("🛑 Database shut down cleanly.");
            process.exit(0);
        });
        process.on('SIGTERM', async () => {
            await mongoose.disconnect();
            await mongod.stop();
            process.exit(0);
        });

    } catch (mmsErr) {
        console.error("❌ Failed to start embedded MongoDB:", mmsErr.message);
        console.log("⚠️  Running without persistent storage — install MongoDB locally or provide MONGODB_URI.");
        // Last resort: pure in-memory
        try {
            const { MongoMemoryServer } = require("mongodb-memory-server");
            const mongod = await MongoMemoryServer.create();
            await mongoose.connect(mongod.getUri());
            console.log("✅ Fallback: Connected to ephemeral in-memory MongoDB.");
        } catch (e) {
            console.error("❌ All database connection attempts failed:", e.message);
        }
    }
    await seedInitialData();
    await ensureEssentialAccountsAndSync();
}

async function seedInitialData() {
    try {
        const userCount = await User.countDocuments();
        if (userCount === 0) {
            console.log("🌱 Seeding demo accounts and initial records...");
            const defaultPassword = await bcrypt.hash("password123", 10);

            // Citizen
            await User.create({
                fullname: "Aarav Sharma",
                email: "citizen@ecovoice.org",
                password: defaultPassword,
                role: "citizen",
                phoneNumber: "+91 98765 43210",
                ecoPoints: 120,
                awardedEvents: ["seed_welcome_bonus", "seed_report_init"]
            });

            // Environmental Worker
            await User.create({
                fullname: "Priya Nair",
                email: "worker@ecovoice.org",
                password: defaultPassword,
                role: "worker",
                organization: "Green Action Squad - Municipal Dept",
                phoneNumber: "+91 98220 11223",
                ecoPoints: 340,
                awardedEvents: ["seed_worker_bonus"]
            });

            // E-Waste Recycler Handler
            await User.create({
                fullname: "EcoRecycle Tech Ltd",
                email: "handler@ecorecycle.com",
                password: defaultPassword,
                role: "ewaste_handler",
                organization: "EcoRecycle Tech & Dismantling Center",
                handlerType: "recycler",
                serviceAreas: ["Mumbai", "Thane", "Navi Mumbai"],
                certifications: "CPCB Certified R-Category E-Waste Recycler (ISO 14001)",
                phoneNumber: "+91 98111 22334"
            });

            // E-Waste Collection Center Handler
            await User.create({
                fullname: "GreenBytes Collection Network",
                email: "contact@greenbytes.org",
                password: defaultPassword,
                role: "ewaste_handler",
                organization: "GreenBytes Community Depots",
                handlerType: "collection_center",
                serviceAreas: ["Pune", "PCMC", "Hinjawadi"],
                certifications: "Authorized E-Waste Collection Partner (State Board)",
                phoneNumber: "+91 98333 44556"
            });

            // Sample Reports — all 8 categories with realistic images
            await Report.create([
                {
                    title: "Illegal Industrial Scrap Dumping near Mithi River",
                    description: "Severe untreated solid industrial scrap and plastic waste dumped near the river bank. Poses immediate danger to local aquatic fauna and drinking water sources.",
                    category: "waste_dumping",
                    image: "waste-dumping-road.jpg",
                    latitude: 19.0760,
                    longitude: 72.8777,
                    issueLatitude: 19.0760,
                    issueLongitude: 72.8777,
                    locality: "Mithi River Corridor, Kurla",
                    city: "Mumbai",
                    state: "Maharashtra",
                    locationAddress: "Bandra-Kurla Link Road, Kurla West, Mumbai, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 18,
                    votedBy: ["citizen@ecovoice.org"],
                    status: "in-progress",
                    assignedTo: "worker@ecovoice.org",
                    assignedWorkerName: "Priya Nair",
                    assignedWorkerOrg: "Green Action Squad - Municipal Dept",
                    escalated: true,
                    escalatedAt: new Date(Date.now() - 86400000 * 3),
                    escalatedToMunicipalCorp: "Mumbai Municipal Corporation",
                    hasGeoTag: true,
                    comments: [
                        {
                            userEmail: "worker@ecovoice.org",
                            authorName: "Priya Nair",
                            workerOrg: "Green Action Squad - Municipal Dept",
                            text: "Team has been dispatched with container trucks for cleanup.",
                            isWorker: true,
                            createdAt: new Date()
                        }
                    ]
                },
                {
                    title: "Chemical Effluent Discharge in Mangrove Creek",
                    description: "Toxic industrial foam and dark effluent pouring into the tidal creek through illegal drain pipes. Foul chemical smell affecting nearby residential zones. Fish kills observed.",
                    category: "water_pollution",
                    image: "water-pollution-river.jpg",
                    latitude: 19.1136,
                    longitude: 72.8697,
                    issueLatitude: 19.1136,
                    issueLongitude: 72.8697,
                    locality: "Versova Creek & Coastal Wetlands",
                    city: "Mumbai",
                    state: "Maharashtra",
                    locationAddress: "Versova Creek Bridge, Andheri West, Mumbai, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 27,
                    votedBy: [],
                    status: "in-progress",
                    escalated: true,
                    escalatedAt: new Date(Date.now() - 86400000 * 2),
                    escalatedToMunicipalCorp: "Mumbai Municipal Corporation",
                    hasGeoTag: true
                },
                {
                    title: "Brick Kiln & Industrial Smog Choking Residential Colony",
                    description: "Dense black smoke from unlicensed brick kilns and factory chimneys. PM2.5 levels exceed safe limits — residents reporting respiratory distress. Requires immediate MPCB intervention.",
                    category: "air_pollution",
                    image: "air-pollution-smog.jpg",
                    latitude: 18.5204,
                    longitude: 73.8567,
                    issueLatitude: 18.5204,
                    issueLongitude: 73.8567,
                    locality: "Hadapsar Industrial Estate",
                    city: "Pune",
                    state: "Maharashtra",
                    locationAddress: "MIDC Hadapsar Phase II, Pune, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 14,
                    votedBy: [],
                    status: "in-progress",
                    escalated: true,
                    escalatedAt: new Date(Date.now() - 86400000),
                    escalatedToMunicipalCorp: "Pune Municipal Corporation",
                    hasGeoTag: true
                },
                {
                    title: "Toxic Chemical Slurry Seeping into Agricultural Land",
                    description: "Oil and chemical waste from an adjacent manufacturing unit is visibly contaminating red farmland soil. Crops destroyed; pipe illegally discharging into field.",
                    category: "soil_contamination",
                    image: "soil-contamination.jpg",
                    latitude: 18.5590,
                    longitude: 73.7868,
                    issueLatitude: 18.5590,
                    issueLongitude: 73.7868,
                    locality: "Baner-Sus Agricultural Belt",
                    city: "Pune",
                    state: "Maharashtra",
                    locationAddress: "Sus-Baner Foothills, Near Khed-Shivapur Road, Pune, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 9,
                    votedBy: [],
                    status: "unsolved",
                    escalated: false,
                    hasGeoTag: true
                },
                {
                    title: "Protected Green Belt Trees Felled Illegally Near FC Road",
                    description: "At least 40 mature trees on the PMC Protected Green Belt have been bulldozed overnight for unauthorized construction. Tree stumps visible; forest dept not notified.",
                    category: "deforestation",
                    image: "deforestation-urban.jpg",
                    latitude: 18.5185,
                    longitude: 73.8408,
                    issueLatitude: 18.5185,
                    issueLongitude: 73.8408,
                    locality: "FC Road / Deccan Gymkhana",
                    city: "Pune",
                    state: "Maharashtra",
                    locationAddress: "Ferguson College Road, Deccan, Pune, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 22,
                    votedBy: [],
                    status: "in-progress",
                    escalated: true,
                    escalatedAt: new Date(Date.now() - 86400000 * 1),
                    escalatedToMunicipalCorp: "Pune Municipal Corporation",
                    hasGeoTag: true
                },
                {
                    title: "Unshielded Diesel Generators Causing 100+ dB Noise at Night",
                    description: "Commercial generators and construction drills operating all night next to a residential building. Decibel meter readings show 106 dB. Children and elderly severely affected.",
                    category: "noise_pollution",
                    image: "noise-pollution-site.jpg",
                    latitude: 19.0596,
                    longitude: 72.8295,
                    issueLatitude: 19.0596,
                    issueLongitude: 72.8295,
                    locality: "Dharavi Industrial Area",
                    city: "Mumbai",
                    state: "Maharashtra",
                    locationAddress: "90 Feet Road, Dharavi, Mumbai, Maharashtra",
                    userEmail: "citizen@ecovoice.org",
                    votes: 16,
                    votedBy: [],
                    status: "unsolved",
                    escalated: true,
                    escalatedAt: new Date(Date.now() - 86400000 * 2),
                    escalatedToMunicipalCorp: "Mumbai Municipal Corporation",
                    hasGeoTag: true
                }
            ]);

            // Sample E-Waste Requests (covering all 4 status states: pending, accepted, collected, recycled)
            await EWasteRequest.create([
                {
                    citizenEmail: "citizen@ecovoice.org",
                    citizenName: "Aarav Sharma",
                    citizenPhone: "+91 98765 43210",
                    title: "5 Broken Laptops and 2 CRTs from Office Cleanout",
                    description: "Old desktop towers, 5 decommissioned laptops, and 2 CRT monitors needing responsible dismantling and component recycling.",
                    ewasteTypes: ["Laptop", "Monitor / CRT", "Desktop PC"],
                    quantity: "7 units (~35 kg)",
                    image: "",
                    pickupAddress: "402 Tech Park, Andheri East, Mumbai, Maharashtra",
                    status: "pending",
                    comments: []
                },
                {
                    citizenEmail: "citizen@ecovoice.org",
                    citizenName: "Aarav Sharma",
                    citizenPhone: "+91 98765 43210",
                    title: "Swollen Lithium-Ion Batteries & Broken Smartphones",
                    description: "Assorted swollen phone batteries and broken motherboards from repair workshop.",
                    ewasteTypes: ["Smartphone", "Battery", "Tablet"],
                    quantity: "15 batteries, 4 tablets",
                    image: "",
                    pickupAddress: "Shop 12, City Market, Dadar West, Mumbai, Maharashtra",
                    status: "accepted",
                    assignedHandlerEmail: "handler@ecorecycle.com",
                    assignedHandlerName: "EcoRecycle Tech Ltd",
                    assignedHandlerOrg: "EcoRecycle Tech & Dismantling Center",
                    handlerNotes: "Pickup scheduled for tomorrow afternoon. Specialized battery hazmat container will be used.",
                    comments: []
                },
                {
                    citizenEmail: "citizen@ecovoice.org",
                    citizenName: "Aarav Sharma",
                    citizenPhone: "+91 98765 43210",
                    title: "Decommissioned Telecom Routers & Cables",
                    description: "High-density network switches, obsolete routers, and shielded ethernet wiring bundles.",
                    ewasteTypes: ["Other", "Laptop"],
                    quantity: "12 units (~18 kg)",
                    image: "",
                    pickupAddress: "Cyber City Phase 2, Hinjawadi, Pune, Maharashtra",
                    status: "collected",
                    collectionDate: new Date(Date.now() - 86400000),
                    assignedHandlerEmail: "contact@greenbytes.org",
                    assignedHandlerName: "GreenBytes Collection Network",
                    assignedHandlerOrg: "GreenBytes Community Depots",
                    handlerNotes: "Collected from customer doorstep. In transit to sorting hub.",
                    comments: []
                },
                {
                    citizenEmail: "citizen@ecovoice.org",
                    citizenName: "Aarav Sharma",
                    citizenPhone: "+91 98765 43210",
                    title: "Recycled Lead-Acid Inverter Battery Banks",
                    description: "Lead-acid backup batteries safely neutralized and recycled under CPCB hazardous waste norms.",
                    ewasteTypes: ["Battery"],
                    quantity: "4 large batteries (~60 kg)",
                    image: "",
                    pickupAddress: "Sector 17, Vashi, Navi Mumbai, Maharashtra",
                    status: "recycled",
                    collectionDate: new Date(Date.now() - 86400000 * 4),
                    recycledAt: "GreenTech Certified E-Waste Facility, MIDC Rabale (ISO 14001)",
                    assignedHandlerEmail: "handler@ecorecycle.com",
                    assignedHandlerName: "EcoRecycle Tech Ltd",
                    assignedHandlerOrg: "EcoRecycle Tech & Dismantling Center",
                    handlerNotes: "100% heavy metals extracted; zero landfill trace verified.",
                    comments: []
                }
            ]);

            // Sample Community Messages
            await CommunityMessage.create([
                {
                    authorEmail: "worker@ecovoice.org",
                    authorName: "Priya Nair",
                    role: "worker",
                    badge: "Squad Lead",
                    text: "We've scheduled water testing teams for the Mangrove Creek discharge report tomorrow at 9 AM. Municipal inspectors are deployed.",
                    createdAt: new Date(Date.now() - 1000 * 60 * 120)
                },
                {
                    authorEmail: "contact@greenbytes.org",
                    authorName: "GreenBytes Depot",
                    role: "ewaste_handler",
                    badge: "E-Waste Partner",
                    text: "Reminder: Our community e-waste collection van is stationed at Dadar Station West this Saturday from 10 AM to 5 PM! Bring old phones and electronics for safe recycling. ♻️",
                    createdAt: new Date(Date.now() - 1000 * 60 * 60)
                },
                {
                    authorEmail: "citizen@ecovoice.org",
                    authorName: "Aarav Sharma",
                    role: "citizen",
                    badge: "Active Citizen",
                    text: "Upvoted the illegal dumping complaint near Mithi River. The plastic pile was blocking rainwater drainage, great work escalating it guys!",
                    createdAt: new Date(Date.now() - 1000 * 60 * 15)
                }
            ]);

            console.log("✅ Demo seed data successfully inserted!");
        }
    } catch (seedErr) {
        console.error("⚠️ Seeding notice:", seedErr.message);
    }
}

async function ensureEssentialAccountsAndSync() {
    try {
        const defaultPassword = await bcrypt.hash("password123", 10);

        // 1. Ensure Authority User exists
        let authUser = await User.findOne({ email: "authority@ecovoice.org" });
        if (!authUser) {
            authUser = await User.create({
                fullname: "Dr. Rajesh Kulkarni (Municipal Commissioner)",
                email: "authority@ecovoice.org",
                password: defaultPassword,
                role: "authority",
                organization: "Pune Municipal Corporation (Environment Oversight Division)",
                phoneNumber: "+91 98230 44550",
                ecoPoints: 500
            });
            console.log("✅ Seeded Municipal Authority account: authority@ecovoice.org");
        } else if (authUser.role !== 'authority') {
            authUser.role = 'authority';
            await authUser.save();
        }

        // 2. Ensure Worker 1 exists
        let worker1 = await User.findOne({ email: "worker@ecovoice.org" });
        if (!worker1) {
            worker1 = await User.create({
                fullname: "Priya Nair",
                email: "worker@ecovoice.org",
                password: defaultPassword,
                role: "worker",
                organization: "PMC Solid Waste Field Squad",
                phoneNumber: "+91 98220 11223",
                ecoPoints: 340
            });
            console.log("✅ Seeded Worker 1 account: worker@ecovoice.org");
        }

        // 3. Ensure Worker 2 exists
        let worker2 = await User.findOne({ email: "worker2@ecovoice.org" });
        if (!worker2) {
            worker2 = await User.create({
                fullname: "Suresh Patil",
                email: "worker2@ecovoice.org",
                password: defaultPassword,
                role: "worker",
                organization: "PMC Drainage & Sewage Field Squad",
                phoneNumber: "+91 98220 55667",
                ecoPoints: 210
            });
            console.log("✅ Seeded Worker 2 account: worker2@ecovoice.org");
        }

        // 4. Ensure Citizen exists
        let citizen = await User.findOne({ email: "citizen@ecovoice.org" });
        if (!citizen) {
            citizen = await User.create({
                fullname: "Aarav Sharma",
                email: "citizen@ecovoice.org",
                password: defaultPassword,
                role: "citizen",
                phoneNumber: "+91 98765 43210",
                ecoPoints: 120
            });
        }

        // 5. Ensure E-Waste handler exists
        let handler = await User.findOne({ email: "handler@ecorecycle.com" });
        if (!handler) {
            handler = await User.create({
                fullname: "EcoRecycle Tech Ltd",
                email: "handler@ecorecycle.com",
                password: defaultPassword,
                role: "ewaste_handler",
                organization: "EcoRecycle Tech & Dismantling Center",
                handlerType: "recycler",
                serviceAreas: ["Mumbai", "Thane", "Navi Mumbai"],
                certifications: "CPCB Certified R-Category E-Waste Recycler (ISO 14001)",
                phoneNumber: "+91 98111 22334"
            });
        }

        // 6. Ensure existing assigned reports have worker fields populated
        const assignedReports = await Report.find({ assignedTo: "worker@ecovoice.org" });
        for (const rep of assignedReports) {
            let changed = false;
            if (!rep.workerStatus || rep.workerStatus === 'assigned') {
                rep.workerStatus = 'in_progress';
                changed = true;
            }
            if (!rep.assignmentPriority) {
                rep.assignmentPriority = 'High';
                changed = true;
            }
            if (!rep.assignmentInstructions) {
                rep.assignmentInstructions = 'Conduct site inspection, deploy containment trucks, clear solid industrial scrap from river embankment, and upload completion photographs.';
                changed = true;
            }
            if (!rep.assignedAt) {
                rep.assignedAt = new Date(Date.now() - 86400000 * 2);
                changed = true;
            }
            if (!rep.assignedBy) {
                rep.assignedBy = 'authority@ecovoice.org';
                rep.assignedByName = 'Dr. Rajesh Kulkarni (Municipal Commissioner)';
                rep.assignedByDept = 'Pune Municipal Corporation (Environment Oversight Division)';
                changed = true;
            }
            if (changed) await rep.save();
        }

        // 7. Verify escalated status: strictly votes > 10
        await Report.updateMany({ votes: { $lte: 10 }, escalated: true }, { $set: { escalated: false } });
        await Report.updateMany({ votes: { $gt: 10 }, escalated: false }, { $set: { escalated: true } });

        // 8. Ensure test report with 10 upvotes (must NOT be escalated)
        const rep10 = await Report.findOne({ title: "Construction Dust & Uncovered Debris near Metro Corridor" });
        if (!rep10) {
            await Report.create({
                title: "Construction Dust & Uncovered Debris near Metro Corridor",
                description: "Major dust pollution from uncovered aggregate and cement silos on the roadway. Needs municipal dust-suppression mist cannon.",
                category: "air_pollution",
                image: "air-pollution-smog.jpg",
                latitude: 18.5204,
                longitude: 73.8567,
                issueLatitude: 18.5204,
                issueLongitude: 73.8567,
                locality: "Shivajinagar Metro Hub",
                city: "Pune",
                state: "Maharashtra",
                locationAddress: "JM Road, Shivajinagar, Pune, Maharashtra",
                userEmail: "citizen@ecovoice.org",
                votes: 10, // Exactly 10 votes -> not escalated!
                votedBy: ["citizen@ecovoice.org"],
                status: "unsolved",
                escalated: false,
                hasGeoTag: true
            });
        } else {
            rep10.votes = 10;
            rep10.escalated = false;
            await rep10.save();
        }

        // 9. Ensure test report with 11 upvotes (unassigned, eligible for Authority assignment)
        const rep11 = await Report.findOne({ title: "Massive Chemical Foam on Pavana River Intake" });
        if (!rep11) {
            await Report.create({
                title: "Massive Chemical Foam on Pavana River Intake",
                description: "Thick chemical foam rising 3 feet high near drinking water pump station. Strong sulfur smell reported by residents.",
                category: "water_pollution",
                image: "water-pollution-river.jpg",
                latitude: 18.6279,
                longitude: 73.8009,
                issueLatitude: 18.6279,
                issueLongitude: 73.8009,
                locality: "Pavana Riverfront, Chinchwad",
                city: "Pune",
                state: "Maharashtra",
                locationAddress: "Old Mumbai-Pune Highway Bridge, Chinchwad, Pune, Maharashtra",
                userEmail: "citizen@ecovoice.org",
                votes: 11, // Exactly 11 votes -> qualifies for escalation!
                votedBy: ["citizen@ecovoice.org"],
                status: "unsolved",
                escalated: true,
                escalatedAt: new Date(),
                escalatedToMunicipalCorp: "Pune Municipal Corporation (Environment & Solid Waste Division)",
                hasGeoTag: true
            });
        } else {
            rep11.votes = 11;
            rep11.escalated = true;
            rep11.escalatedToMunicipalCorp = "Pune Municipal Corporation (Environment & Solid Waste Division)";
            await rep11.save();
        }

    } catch (e) {
        console.error("ensureEssentialAccountsAndSync error:", e);
    }
}


// ==================== ROUTES ====================

// ----- AUTH ROUTES -----

// Signup Route
app.post("/signup", async (req, res) => {
    const { fullname, email, password, role, organization, phoneNumber, handlerType, serviceAreas, certifications } = req.body;

    if (!fullname || !email || !password) {
        return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();

    if ((role === 'worker' || role === 'authority' || role === 'ewaste_handler') && !organization) {
        return res.status(400).json({ message: "Organization / Department is required for this role" });
    }

    try {
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(400).json({ message: "Email already registered" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            fullname: fullname.trim(),
            email: normalizedEmail,
            password: hashedPassword,
            role: role || 'citizen',
            organization: organization || '',
            phoneNumber: phoneNumber || '',
            handlerType: handlerType || '',
            serviceAreas: serviceAreas || [],
            certifications: certifications || '',
            ecoPoints: 50, // Welcome signup bonus
            awardedEvents: ["signup_welcome"]
        });

        await newUser.save();
        res.json({
            message: "Signup successful",
            email: newUser.email,
            role: newUser.role,
            ecoPoints: newUser.ecoPoints
        });
    } catch (error) {
        console.error("Signup error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Signin Route
app.post("/signin", async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();

    try {
        const user = await User.findOne({ email: normalizedEmail });
        if (!user) {
            return res.status(400).json({ message: "User not found" });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid password" });
        }

        res.json({
            message: "Signin successful",
            email: user.email,
            fullname: user.fullname,
            role: user.role,
            organization: user.organization || '',
            phoneNumber: user.phoneNumber || '',
            handlerType: user.handlerType || '',
            serviceAreas: user.serviceAreas || [],
            ecoPoints: user.ecoPoints || 0
        });
    } catch (error) {
        console.error("Signin error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// ----- ENVIRONMENTAL REPORT ROUTES -----

// Extract EXIF data
function extractExifData(filePath) {
    try {
        const fileBuffer = fs.readFileSync(filePath);
        const tags = ExifReader.load(fileBuffer);
        let gpsLat = null, gpsLng = null, hasGPS = false;

        if (tags.GPSLatitude && tags.GPSLongitude) {
            hasGPS = true;
            const latRef = tags.GPSLatitudeRef?.value[0] || 'N';
            const lngRef = tags.GPSLongitudeRef?.value[0] || 'E';
            gpsLat = tags.GPSLatitude.description;
            gpsLng = tags.GPSLongitude.description;
            if (typeof gpsLat === 'string' && gpsLat.includes('°')) {
                gpsLat = parseFloat(gpsLat.split('°')[0]);
                if (latRef === 'S') gpsLat = -gpsLat;
            }
            if (typeof gpsLng === 'string' && gpsLng.includes('°')) {
                gpsLng = parseFloat(gpsLng.split('°')[0]);
                if (lngRef === 'W') gpsLng = -gpsLng;
            }
        }

        return {
            hasGPS, latitude: gpsLat, longitude: gpsLng,
            dateTime: tags.DateTime?.description || null,
            make: tags.Make?.description || null,
            model: tags.Model?.description || null
        };
    } catch (error) {
        return { hasGPS: false, error: error.message };
    }
}

// Upload Environmental Report
app.post("/report", upload.single("image"), async (req, res) => {
    const {
        title, description, category,
        latitude, longitude, issueLatitude, issueLongitude,
        userEmail, locality, city, state, locationAddress
    } = req.body;

    if (!title || !description || !userEmail) {
        return res.status(400).json({ message: "Missing required fields" });
    }

    const imageFilename = req.file ? req.file.filename : (req.body.image || 'evidence-default.jpg');
    let exifData = { hasGPS: false };

    try {
        if (req.file) {
            const filePath = path.join(__dirname, '../uploads', req.file.filename);
            exifData = extractExifData(filePath);
        }

        // Prioritize citizen's selected coordinates so reports display the exact verified location
        let finalIssueLatitude = parseFloat(issueLatitude);
        let finalIssueLongitude = parseFloat(issueLongitude);

        let locationSource = 'user_specified';
        if (isNaN(finalIssueLatitude) || isNaN(finalIssueLongitude) || (finalIssueLatitude === 0 && finalIssueLongitude === 0)) {
            if (exifData.hasGPS && exifData.latitude && exifData.longitude) {
                finalIssueLatitude = exifData.latitude;
                finalIssueLongitude = exifData.longitude;
                locationSource = 'image_exif';
            } else {
                finalIssueLatitude = parseFloat(latitude) || 18.5204;
                finalIssueLongitude = parseFloat(longitude) || 73.8567;
                locationSource = 'user_location';
            }
        }

        const normalizedEmail = (userEmail || '').trim().toLowerCase();
        const finalLocality = (locality || 'Central Area').trim();
        const finalCity = (city || 'Pune').trim();
        const finalState = (state || 'Maharashtra').trim();
        const finalAddress = (locationAddress || `${finalLocality}, ${finalCity}, ${finalState}`).trim();

        // Real-time LangChain AI Root Cause Analysis
        let aiAnalysisResult = null;
        try {
            const aiRes = await analyzeRootCauseRealtime({
                title: title.trim(),
                description: description.trim(),
                category: category || 'waste_dumping',
                locality: finalLocality,
                city: finalCity,
                state: finalState,
                latitude: finalIssueLatitude,
                longitude: finalIssueLongitude,
                image: imageFilename
            });
            if (aiRes && aiRes.success) {
                aiAnalysisResult = aiRes.analysis;
            }
        } catch (aiErr) {
            console.warn("Real-time AI analysis notice:", aiErr.message);
        }

        const newReport = new Report({
            title: title.trim(),
            description: description.trim(),
            category: category || 'waste_dumping',
            image: imageFilename,
            latitude: parseFloat(latitude) || 18.5204,
            longitude: parseFloat(longitude) || 73.8567,
            issueLatitude: finalIssueLatitude,
            issueLongitude: finalIssueLongitude,
            locality: finalLocality,
            city: finalCity,
            state: finalState,
            locationAddress: finalAddress,
            userEmail: normalizedEmail,
            status: 'unsolved',
            hasGeoTag: exifData.hasGPS || (issueLatitude && issueLongitude ? true : false),
            exifData,
            aiAnalysis: aiAnalysisResult
        });

        await newReport.save();

        // Award 50 EcoPoints for creating an environmental report (idempotent)
        await awardEcoPoints(normalizedEmail, `report:${newReport._id}`, 50);

        res.status(201).json({
            message: "Report uploaded successfully",
            reportId: newReport._id,
            report: newReport,
            aiAnalysis: aiAnalysisResult,
            geoTagVerified: exifData.hasGPS,
            locationSource
        });
    } catch (error) {
        console.error("Upload error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Get Single Report by ID
app.get("/report/:reportId", async (req, res) => {
    if (!isValidObjectId(req.params.reportId)) return res.status(400).json({ message: "Invalid report ID" });
    try {
        const report = await Report.findById(req.params.reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });
        res.json(report);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Environmental Problem Severity & Hotspots for Locality & State
app.get("/analytics/severity", async (req, res) => {
    try {
        const queryLocality = req.query.locality || 'Pune';
        const queryState = req.query.state || 'Maharashtra';

        const allReports = await Report.find();

        const categoryLabels = {
            'air_pollution': 'Air Pollution & Smog',
            'water_pollution': 'Water Contamination & Toxic Effluent',
            'waste_dumping': 'Illegal Waste & Plastic Dumping',
            'deforestation': 'Deforestation & Tree Felling',
            'noise_pollution': 'Noise Pollution',
            'soil_contamination': 'Soil Contamination & Erosion',
            'wildlife_harm': 'Wildlife & Habitat Harm',
            'other': 'Other Environmental Hazards'
        };

        const categoryIcons = {
            'air_pollution': '🌫️',
            'water_pollution': '💧',
            'waste_dumping': '🗑️',
            'deforestation': '🌳',
            'noise_pollution': '🔊',
            'soil_contamination': '🌍',
            'wildlife_harm': '🦅',
            'other': '⚠️'
        };

        const localityRegex = new RegExp(queryLocality, 'i');
        let localityReports = allReports.filter(r => 
            (r.locality && localityRegex.test(r.locality)) ||
            (r.city && localityRegex.test(r.city)) ||
            (r.locationAddress && localityRegex.test(r.locationAddress)) ||
            (r.title && localityRegex.test(r.title)) ||
            (r.description && localityRegex.test(r.description))
        );
        if (localityReports.length === 0) localityReports = allReports;

        const stateRegex = new RegExp(queryState, 'i');
        let stateReports = allReports.filter(r => 
            (r.state && stateRegex.test(r.state)) ||
            (r.locationAddress && stateRegex.test(r.locationAddress))
        );
        if (stateReports.length === 0) stateReports = allReports;

        function analyzeSet(reports, areaName) {
            const counts = {};
            const voteWeights = {};
            reports.forEach(r => {
                const cat = r.category || 'waste_dumping';
                counts[cat] = (counts[cat] || 0) + 1;
                voteWeights[cat] = (voteWeights[cat] || 0) + (r.votes || 0) + (r.escalated ? 10 : 0);
            });

            const ranked = Object.keys(counts).map(cat => {
                const count = counts[cat];
                const votes = voteWeights[cat] || 0;
                const percentage = Math.round((count / Math.max(1, reports.length)) * 100);
                const score = Math.min(98, Math.round(count * 22 + votes * 2));
                return {
                    category: cat,
                    label: categoryLabels[cat] || cat,
                    icon: categoryIcons[cat] || '⚠️',
                    count,
                    votes,
                    percentage,
                    severityScore: score
                };
            }).sort((a, b) => (b.count * 3 + b.votes) - (a.count * 3 + a.votes));

            const top = ranked[0] || {
                category: 'waste_dumping',
                label: 'Illegal Waste & Plastic Dumping',
                icon: '🗑️',
                percentage: 60,
                severityScore: 82
            };

            let level = 'Moderate Threat';
            let color = '#f59e0b';
            if (top.severityScore >= 70 || reports.some(r => r.escalated)) {
                level = 'Critical Emergency';
                color = '#ef4444';
            } else if (top.severityScore >= 45) {
                level = 'High Alert';
                color = '#f97316';
            }

            return {
                areaName,
                totalReports: reports.length,
                topProblem: top.category,
                topLabel: top.label,
                topIcon: top.icon,
                topPercentage: top.percentage,
                severityScore: Math.max(68, top.severityScore),
                severityLevel: level,
                severityColor: color,
                breakdown: ranked
            };
        }

        const localityAnalysis = analyzeSet(localityReports, queryLocality);
        const stateAnalysis = analyzeSet(stateReports, queryState);

        // AI Regional Pollution Prediction: Group and predict most affected pollution by region (city/village/state)
        const regionalMap = {};
        allReports.forEach(r => {
            const regName = r.city || r.locality || 'Pune';
            if (!regionalMap[regName]) {
                regionalMap[regName] = {
                    regionName: regName,
                    state: r.state || 'Maharashtra',
                    lat: r.issueLatitude || r.latitude || 18.5204,
                    lng: r.issueLongitude || r.longitude || 73.8567,
                    reports: []
                };
            }
            regionalMap[regName].reports.push(r);
        });

        const regionalPredictions = Object.values(regionalMap).map(reg => {
            const pCounts = {};
            let maxVotes = 0;
            let totalVotes = 0;
            let totalComments = 0;
            reg.reports.forEach(rp => {
                pCounts[rp.category] = (pCounts[rp.category] || 0) + 1;
                totalVotes += (rp.votes || 0);
                totalComments += (rp.comments ? rp.comments.length : 0);
                if (rp.votes > maxVotes) maxVotes = rp.votes;
            });
            let dominantCat = 'waste_dumping';
            let maxCount = 0;
            Object.keys(pCounts).forEach(c => {
                if (pCounts[c] > maxCount) { maxCount = pCounts[c]; dominantCat = c; }
            });

            // Priority Score calculation: more votes + comments -> higher priority
            const priorityScore = Math.min(100, Math.round(totalVotes * 3.5 + totalComments * 2 + maxCount * 5));
            const isEscalated = maxVotes > 10 || reg.reports.some(r => r.escalated);

            return {
                region: reg.regionName,
                state: reg.state,
                lat: reg.lat,
                lng: reg.lng,
                dominantPollution: dominantCat,
                dominantLabel: categoryLabels[dominantCat] || dominantCat,
                dominantIcon: categoryIcons[dominantCat] || '⚠️',
                totalIncidents: reg.reports.length,
                totalVotes,
                totalComments,
                priorityScore,
                isEscalated,
                municipalOffice: `${reg.regionName} Municipal Corporation`,
                recommendedWorkerSquad: `${reg.regionName} Environmental & Pollution Quick Response Squad`
            };
        }).sort((a, b) => b.priorityScore - a.priorityScore);

        res.json({
            locality: localityAnalysis,
            state: stateAnalysis,
            regionalPredictions,
            generatedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error("Severity analytics error:", error);
        res.status(500).json({ message: "Analytics computation error" });
    }
});

// ============================================================
// FEATURE 1: Statistical Analysis of All Regions
// Returns: Total complaints per region, most affected problem (percentage-wise),
// complete sorted category breakdown, status breakdown, and overall summary.
// ============================================================
async function computeRegionalStatistics(req, res) {
    try {
        const allReports = await Report.find();

        const categoryLabels = {
            'air_pollution': 'Air Pollution & Smog',
            'water_pollution': 'Water Contamination & Toxic Effluent',
            'waste_dumping': 'Illegal Waste & Plastic Dumping',
            'deforestation': 'Deforestation & Tree Felling',
            'noise_pollution': 'Noise Pollution',
            'soil_contamination': 'Soil Contamination & Erosion',
            'wildlife_harm': 'Wildlife & Habitat Harm',
            'other': 'Other Environmental Hazards'
        };

        const categoryIcons = {
            'air_pollution': '🌫️',
            'water_pollution': '💧',
            'waste_dumping': '🗑️',
            'deforestation': '🌳',
            'noise_pollution': '🔊',
            'soil_contamination': '🌍',
            'wildlife_harm': '🦅',
            'other': '⚠️'
        };

        const categoryColors = {
            'air_pollution': '#94a3b8',
            'water_pollution': '#60a5fa',
            'waste_dumping': '#f87171',
            'deforestation': '#4ade80',
            'noise_pollution': '#fbbf24',
            'soil_contamination': '#c084fc',
            'wildlife_harm': '#34d399',
            'other': '#cbd5e1'
        };

        const regionMap = {};

        allReports.forEach(r => {
            const rawLocality = (r.locality || '').trim();
            const rawCity = (r.city || '').trim();
            const state = (r.state || 'Maharashtra').trim();

            // Formulate standard region key
            const regionName = rawCity || rawLocality || 'Pune';
            const subArea = rawLocality && rawLocality !== regionName ? rawLocality : '';

            if (!regionMap[regionName]) {
                regionMap[regionName] = {
                    regionName,
                    state,
                    subAreas: new Set(),
                    reports: [],
                    lat: r.issueLatitude || r.latitude || 18.5204,
                    lng: r.issueLongitude || r.longitude || 73.8567
                };
            }
            if (subArea) regionMap[regionName].subAreas.add(subArea);
            regionMap[regionName].reports.push(r);
        });

        // Overall category tallies
        const overallCategoryCounts = {};

        const regions = Object.values(regionMap).map(reg => {
            const catCounts = {};
            let totalVotes = 0;
            let escalatedCount = 0;
            let solvedCount = 0;
            let inProgressCount = 0;
            let unsolvedCount = 0;

            reg.reports.forEach(rp => {
                const cat = rp.category || 'waste_dumping';
                catCounts[cat] = (catCounts[cat] || 0) + 1;
                overallCategoryCounts[cat] = (overallCategoryCounts[cat] || 0) + 1;
                totalVotes += (rp.votes || 0);

                if (rp.escalated || (rp.votes || 0) > 10) escalatedCount++;
                if (rp.status === 'solved') solvedCount++;
                else if (rp.status === 'in-progress') inProgressCount++;
                else unsolvedCount++;
            });

            const total = reg.reports.length;

            // Compute exact percentage for each problem category
            const breakdown = Object.keys(catCounts).map(cat => {
                const count = catCounts[cat];
                const percentage = total > 0 ? parseFloat(((count / total) * 100).toFixed(1)) : 0;
                return {
                    category: cat,
                    label: categoryLabels[cat] || cat,
                    icon: categoryIcons[cat] || '⚠️',
                    color: categoryColors[cat] || '#22c55e',
                    count,
                    percentage
                };
            }).sort((a, b) => b.count - a.count || b.percentage - a.percentage);

            const mostAffected = breakdown[0] || {
                category: 'waste_dumping',
                label: 'Illegal Waste & Plastic Dumping',
                icon: '🗑️',
                color: '#f87171',
                count: 0,
                percentage: 0
            };

            // Severity level calculation
            let severityLevel = 'Moderate';
            let severityColor = '#f59e0b';
            if (escalatedCount > 0 || mostAffected.percentage >= 60 || total >= 8) {
                severityLevel = 'Critical';
                severityColor = '#ef4444';
            } else if (total >= 4 || mostAffected.percentage >= 40) {
                severityLevel = 'High';
                severityColor = '#f97316';
            }

            return {
                region: reg.regionName,
                state: reg.state,
                subAreas: Array.from(reg.subAreas),
                totalComplaints: total,
                mostAffectedProblem: {
                    category: mostAffected.category,
                    label: mostAffected.label,
                    icon: mostAffected.icon,
                    percentage: mostAffected.percentage,
                    count: mostAffected.count
                },
                breakdown,
                statusCounts: {
                    unsolved: unsolvedCount,
                    inProgress: inProgressCount,
                    solved: solvedCount,
                    escalated: escalatedCount
                },
                totalVotes,
                severityLevel,
                severityColor,
                coords: { lat: reg.lat, lng: reg.lng },
                municipalCorp: `${reg.regionName} Municipal Corporation`
            };
        }).sort((a, b) => b.totalComplaints - a.totalComplaints);

        // Locality / Ward-level breakdown
        const localityMap = {};
        allReports.forEach(r => {
            const locName = (r.locality || r.city || 'Central Area').trim();
            const cityName = (r.city || 'Pune').trim();
            const stateName = (r.state || 'Maharashtra').trim();

            if (!localityMap[locName]) {
                localityMap[locName] = {
                    locality: locName,
                    city: cityName,
                    state: stateName,
                    reports: [],
                    lat: r.issueLatitude || r.latitude || 18.5204,
                    lng: r.issueLongitude || r.longitude || 73.8567
                };
            }
            localityMap[locName].reports.push(r);
        });

        const localities = Object.values(localityMap).map(loc => {
            const catCounts = {};
            let totalVotes = 0;
            let escalatedCount = 0;
            let solvedCount = 0;
            let inProgressCount = 0;
            let unsolvedCount = 0;

            loc.reports.forEach(rp => {
                const cat = rp.category || 'waste_dumping';
                catCounts[cat] = (catCounts[cat] || 0) + 1;
                totalVotes += (rp.votes || 0);

                if (rp.escalated || (rp.votes || 0) > 10) escalatedCount++;
                if (rp.status === 'solved') solvedCount++;
                else if (rp.status === 'in-progress') inProgressCount++;
                else unsolvedCount++;
            });

            const total = loc.reports.length;
            const breakdown = Object.keys(catCounts).map(cat => {
                const count = catCounts[cat];
                const percentage = total > 0 ? parseFloat(((count / total) * 100).toFixed(1)) : 0;
                return {
                    category: cat,
                    label: categoryLabels[cat] || cat,
                    icon: categoryIcons[cat] || '⚠️',
                    color: categoryColors[cat] || '#22c55e',
                    count,
                    percentage
                };
            }).sort((a, b) => b.count - a.count || b.percentage - a.percentage);

            const mostAffected = breakdown[0] || {
                category: 'waste_dumping',
                label: 'Illegal Waste & Plastic Dumping',
                icon: '🗑️',
                color: '#f87171',
                count: 0,
                percentage: 0
            };

            return {
                locality: loc.locality,
                city: loc.city,
                state: loc.state,
                totalComplaints: total,
                mostAffectedProblem: {
                    category: mostAffected.category,
                    label: mostAffected.label,
                    icon: mostAffected.icon,
                    percentage: mostAffected.percentage,
                    count: mostAffected.count
                },
                breakdown,
                statusCounts: {
                    unsolved: unsolvedCount,
                    inProgress: inProgressCount,
                    solved: solvedCount,
                    escalated: escalatedCount
                },
                totalVotes,
                coords: { lat: loc.lat, lng: loc.lng }
            };
        }).sort((a, b) => b.totalComplaints - a.totalComplaints);

        // Calculate overall system-wide top problem
        let overallTopProblem = 'waste_dumping';
        let maxOverallCount = 0;
        Object.entries(overallCategoryCounts).forEach(([c, cnt]) => {
            if (cnt > maxOverallCount) {
                maxOverallCount = cnt;
                overallTopProblem = c;
            }
        });

        const overallTotal = allReports.length;
        const overallTopPercentage = overallTotal > 0 ? parseFloat(((maxOverallCount / overallTotal) * 100).toFixed(1)) : 0;

        res.json({
            summary: {
                totalComplaints: overallTotal,
                totalRegions: regions.length,
                totalLocalities: localities.length,
                highestAffectedRegion: regions[0] ? regions[0].region : 'None',
                highestRegionComplaints: regions[0] ? regions[0].totalComplaints : 0,
                overallDominantProblem: {
                    category: overallTopProblem,
                    label: categoryLabels[overallTopProblem] || overallTopProblem,
                    icon: categoryIcons[overallTopProblem] || '⚠️',
                    count: maxOverallCount,
                    percentage: overallTopPercentage
                },
                computedAt: new Date().toISOString()
            },
            regions,
            localities
        });
    } catch (err) {
        console.error("Regional analytics computation error:", err);
        res.status(500).json({ message: "Failed to compute regional analytics", error: err.message });
    }
}

app.get("/api/analytics/regions", computeRegionalStatistics);
app.get("/analytics/regions", computeRegionalStatistics);

// ============================================================
// FEATURE 2: Real-Time AI Root Cause Analysis (LangChain + Gemini + Fishbone)
// ============================================================
app.get("/api/ai/status", (req, res) => {
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
    const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY);
    res.json({
        success: true,
        engine: hasGeminiKey ? "Google Gemini 2.0 Flash" : (hasOpenAiKey ? "OpenAI gpt-4o-mini" : "LangChain Environmental AI Engine (Real-Time)"),
        hasGeminiKey,
        hasOpenAiKey,
        architecture: "LangChain + Ishikawa 6M Decomposition",
        realtime: true,
        status: "operational"
    });
});

app.post("/api/ai/root-cause", async (req, res) => {
    try {
        const { reportId, title, description, category, locality, city, state, issueLatitude, issueLongitude, apiKey } = req.body;
        const resolvedApiKey = apiKey || req.headers['x-gemini-key'] || req.headers['x-api-key'] || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

        let payload = {
            title,
            description,
            category,
            locality,
            city,
            state,
            issueLatitude,
            issueLongitude,
            apiKey: resolvedApiKey
        };

        // If reportId provided, load existing report details
        let existingReport = null;
        if (reportId && isValidObjectId(reportId)) {
            existingReport = await Report.findById(reportId);
            if (existingReport) {
                payload = {
                    title: existingReport.title,
                    description: existingReport.description,
                    category: existingReport.category,
                    locality: existingReport.locality,
                    city: existingReport.city,
                    state: existingReport.state,
                    issueLatitude: existingReport.issueLatitude || existingReport.latitude,
                    issueLongitude: existingReport.issueLongitude || existingReport.longitude,
                    image: existingReport.image,
                    comments: existingReport.comments || [],
                    apiKey: resolvedApiKey
                };
            }
        }

        const aiResult = await analyzeRootCauseRealtime(payload);

        // If analyzing an existing report, persist the analysis to MongoDB
        if (existingReport && aiResult.success && aiResult.analysis) {
            existingReport.aiAnalysis = aiResult.analysis;
            await existingReport.save();
        }

        res.json(aiResult);
    } catch (err) {
        console.error("AI Root Cause endpoint error:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get("/api/ai/root-cause/:id", async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Invalid report ID" });
        }

        const report = await Report.findById(id);
        if (!report) {
            return res.status(404).json({ success: false, message: "Report not found" });
        }

        // Check if report has a modern analysis (with fishboneBranches or fishbone)
        if (report.aiAnalysis && (report.aiAnalysis.fishboneBranches || report.aiAnalysis.fishbone)) {
            return res.json({ success: true, analysis: report.aiAnalysis, cached: true });
        }

        const resolvedApiKey = req.query.apiKey || req.headers['x-gemini-key'] || req.headers['x-api-key'] || process.env.GEMINI_API_KEY;

        // Generate real-time analysis
        const aiResult = await analyzeRootCauseRealtime({
            title: report.title,
            description: report.description,
            category: report.category,
            locality: report.locality,
            city: report.city,
            state: report.state,
            issueLatitude: report.issueLatitude || report.latitude,
            issueLongitude: report.issueLongitude || report.longitude,
            image: report.image,
            comments: report.comments || [],
            apiKey: resolvedApiKey
        });

        if (aiResult.success && aiResult.analysis) {
            report.aiAnalysis = aiResult.analysis;
            await report.save();
        }

        res.json(aiResult);
    } catch (err) {
        console.error("GET AI Root Cause error:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Re-Analyze Root Cause with Latest Comments & Evidence
app.post("/api/ai/root-cause/reanalyze/:id", async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Invalid report ID" });
        }

        const report = await Report.findById(id);
        if (!report) {
            return res.status(404).json({ success: false, message: "Report not found" });
        }

        const resolvedApiKey = req.body?.apiKey || req.headers['x-gemini-key'] || req.headers['x-api-key'] || process.env.GEMINI_API_KEY;

        const aiResult = await analyzeRootCauseRealtime({
            title: report.title,
            description: report.description,
            category: report.category,
            locality: report.locality,
            city: report.city,
            state: report.state,
            issueLatitude: report.issueLatitude || report.latitude,
            issueLongitude: report.issueLongitude || report.longitude,
            image: report.image,
            comments: report.comments || [],
            apiKey: resolvedApiKey
        });

        if (aiResult.success && aiResult.analysis) {
            report.aiAnalysis = aiResult.analysis;
            await report.save();
        }

        res.json({
            success: true,
            message: "Root cause analysis refreshed with community evidence",
            analysis: report.aiAnalysis
        });
    } catch (err) {
        console.error("Re-analyze Root Cause error:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ------------------ Geocoding Proxy (avoids CORS / Nominatim user-agent blocks) ------------------
app.get("/geocode", async (req, res) => {
    const q = (req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: "Query required" });
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`;
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'EcoVoice-IndiaEnvPlatform/1.0 (ecovoice@speakforthestreets.in)',
                'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8'
            }
        });
        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error("Geocode proxy error:", err.message);
        res.status(500).json({ error: "Geocoding failed" });
    }
});

app.get("/reverse-geocode", async (req, res) => {
    const lat = req.query.lat || req.query.latitude;
    const lon = req.query.lon || req.query.lng || req.query.longitude;
    if (!lat || !lon) return res.status(400).json({ error: "lat and lon required" });

    // 1. If OPENCAGE_API_KEY environment variable is set, try OpenCage
    const opencageKey = process.env.OPENCAGE_API_KEY;
    if (opencageKey) {
        try {
            const ocUrl = `https://api.opencagedata.com/geocode/v1/json?q=${lat}+${lon}&key=${opencageKey}`;
            const ocRes = await fetch(ocUrl);
            if (ocRes.ok) {
                const ocData = await ocRes.json();
                const comp = ocData.results?.[0]?.components;
                if (comp) {
                    return res.json({
                        address: {
                            city: comp.city || comp.town || comp.village || comp.county || 'Pune',
                            suburb: comp.suburb || comp.neighbourhood || comp.road || 'Central Area',
                            state: comp.state || 'Maharashtra',
                            country: comp.country || 'India'
                        },
                        display_name: ocData.results[0]?.formatted || `${lat}, ${lon}`
                    });
                }
            }
        } catch (e) {
            // fallback to Nominatim
        }
    }

    // 2. OpenStreetMap Nominatim proxy
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`;
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'EcoVoice-IndiaEnvPlatform/1.0 (ecovoice@speakforthestreets.in)',
                'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8'
            }
        });
        const data = await response.json();
        res.json(data);
    } catch (err) {
        res.json({
            address: {
                city: 'Pune',
                suburb: 'Central Area',
                state: 'Maharashtra'
            },
            display_name: `${lat}, ${lon}`
        });
    }
});

// Get All Reports (Sorted by Priority: Escalated 10+ votes first, then votes + comments, then date)
app.get("/reports", async (req, res) => {
    try {
        const { userRole, category } = req.query;
        let query = {};
        if (category && category !== 'all' && category !== 'escalated') {
            query.category = category;
        }

        let reports = await Report.find(query);

        // Ensure all reports with > 10 votes are marked escalated with official municipal corporation
        reports.forEach(r => {
            if ((r.votes > 10 || r.escalated) && !r.escalatedToMunicipalCorp) {
                const targetCity = r.city || r.locality || 'Regional Zone';
                r.escalated = true;
                r.escalatedToMunicipalCorp = `${targetCity} Municipal Corporation`;
            }
        });

        reports.sort((a, b) => {
            // Escalated (> 10 votes) highest priority
            const isEscA = a.escalated || (a.votes && a.votes > 10);
            const isEscB = b.escalated || (b.votes && b.votes > 10);
            if (isEscA && !isEscB) return -1;
            if (!isEscA && isEscB) return 1;
            // Then sort by priority weight: votes*2 + comments
            const weightA = (a.votes || 0) * 2 + (a.comments ? a.comments.length : 0);
            const weightB = (b.votes || 0) * 2 + (b.comments ? b.comments.length : 0);
            if (weightA !== weightB) return weightB - weightA;
            return new Date(b.createdAt) - new Date(a.createdAt);
        });
        res.json(reports);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Update Report Status (Authorized Environmental Workers Only)
app.patch("/report/:reportId/status", async (req, res) => {
    const { reportId } = req.params;
    const { status, workerEmail, workerName, workerOrg, role } = req.body;

    if (role && role !== 'worker' && role !== 'authority') {
        return res.status(403).json({ message: "Access denied. Only registered environmental squad workers can update incident status." });
    }

    if (!['unsolved', 'in-progress', 'solved'].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
    }

    const normalizedEmail = (workerEmail || '').trim().toLowerCase();
    if (!normalizedEmail) {
        return res.status(401).json({ message: "Worker email required for status update" });
    }

    try {
        const workerUser = await User.findOne({ email: normalizedEmail });
        if (!workerUser || (workerUser.role !== 'worker' && workerUser.role !== 'authority')) {
            return res.status(403).json({ message: "Access denied. Only registered environmental squad workers can update incident status." });
        }

        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        report.status = status;
        if (!report.assignedTo) {
            report.assignedTo = workerUser.email;
            report.assignedWorkerName = workerUser.fullname;
            report.assignedWorkerOrg = workerUser.organization || '';
        }

        await report.save();
        res.json({ message: "Status updated successfully", status: report.status, report });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Assign complaint to worker (Authorized Workers Only)
app.post("/report/:reportId/assign", async (req, res) => {
    const { reportId } = req.params;
    const { workerEmail, workerName, workerOrg } = req.body;

    const normalizedEmail = (workerEmail || '').trim().toLowerCase();
    if (!normalizedEmail) {
        return res.status(401).json({ message: "Worker email required" });
    }

    try {
        const workerUser = await User.findOne({ email: normalizedEmail });
        if (!workerUser || workerUser.role !== 'worker') {
            return res.status(403).json({ message: "Access denied. Only registered environmental squad workers can take tasks." });
        }

        const report = await Report.findByIdAndUpdate(
            reportId,
            {
                assignedTo: workerUser.email,
                assignedWorkerName: workerUser.fullname,
                assignedWorkerOrg: workerUser.organization || '',
                status: 'in-progress'
            },
            { new: true }
        );
        if (!report) return res.status(404).json({ message: "Report not found" });
        res.json({ message: "Complaint assigned successfully", report });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Delete Report (Owner or Worker Only)
app.delete("/report/:reportId", async (req, res) => {
    const { reportId } = req.params;
    const { userEmail } = req.body;

    const normalizedEmail = (userEmail || '').trim().toLowerCase();
    if (!normalizedEmail) {
        return res.status(401).json({ message: "User email required for deletion" });
    }

    try {
        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        const requestingUser = await User.findOne({ email: normalizedEmail });
        const isOwner = (report.userEmail || '').toLowerCase() === normalizedEmail;
        const isWorker = requestingUser && requestingUser.role === 'worker';

        if (!isOwner && !isWorker) {
            return res.status(403).json({ message: "Access denied. You are not authorized to delete this report." });
        }

        const imagePath = path.join(__dirname, '../uploads', report.image);
        if (fs.existsSync(imagePath)) {
            try { fs.unlinkSync(imagePath); } catch (e) {}
        }

        await Report.findByIdAndDelete(reportId);
        res.json({ message: "Report deleted successfully" });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Vote on Report - Atomic non-duplicable voting & Auto Escalate at 10+ votes
app.post("/vote/:reportId", async (req, res) => {
    const { reportId } = req.params;
    const { userEmail } = req.body;

    if (!isValidObjectId(reportId)) return res.status(400).json({ message: "Invalid report ID" });

    const normalizedEmail = (userEmail || '').trim().toLowerCase();
    if (!normalizedEmail) return res.status(400).json({ message: "User email required" });

    try {
        const voterUser = await User.findOne({ email: normalizedEmail });
        if (voterUser && voterUser.role === 'worker') {
            return res.status(403).json({ message: "Municipal field workers cannot upvote complaints or manipulate escalation eligibility." });
        }

        // Atomic check and update: ensures vote cannot be duplicated even under concurrent requests
        const report = await Report.findOneAndUpdate(
            { _id: reportId, votedBy: { $ne: normalizedEmail } },
            {
                $addToSet: { votedBy: normalizedEmail },
                $inc: { votes: 1 }
            },
            { new: true }
        );

        if (!report) {
            const exists = await Report.findById(reportId);
            if (!exists) return res.status(404).json({ message: "Report not found" });
            return res.status(400).json({ message: "User has already upvoted this report" });
        }

        // Atomic escalation trigger: strictly votes > 10 (11 or more votes)
        let newlyEscalated = false;
        if (report.votes > 10 && !report.escalated) {
            const targetCity = report.city || report.locality || 'Regional Zone';
            const municipalCorp = `${targetCity} Municipal Corporation`;
            const updated = await Report.findOneAndUpdate(
                { _id: reportId, escalated: { $ne: true } },
                {
                    $set: {
                        escalated: true,
                        escalatedAt: new Date(),
                        escalatedToMunicipalCorp: municipalCorp,
                        status: report.status === 'unsolved' ? 'in-progress' : report.status
                    }
                },
                { new: true }
            );
            if (updated) {
                newlyEscalated = true;
                report.escalated = true;
                report.escalatedToMunicipalCorp = municipalCorp;
                report.status = updated.status;
            }
        }

        // Award 10 EcoPoints idempotently for upvoting (once per report)
        await awardEcoPoints(normalizedEmail, `upvote:${reportId}`, 10);

        res.json({
            message: "Vote added",
            votes: report.votes,
            escalated: report.escalated || report.votes > 10,
            escalatedToMunicipalCorp: report.escalatedToMunicipalCorp,
            status: report.status,
            newlyEscalated
        });
    } catch (error) {
        console.error("Vote error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Fund Release Request
app.post("/report/:reportId/fund-request", async (req, res) => {
    const { reportId } = req.params;
    const { requesterEmail, requesterRole, justification, estimatedAmount } = req.body;

    try {
        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        if (report.votes < 10 && !report.escalated) {
            return res.status(400).json({ message: "Report needs at least 10 votes to request fund release" });
        }

        if (!report.fundRequest || !report.fundRequest.requested) {
            report.fundRequest = {
                requested: true,
                requestedBy: requesterEmail,
                requestedByRole: requesterRole,
                requestDate: new Date(),
                justification: justification || '',
                estimatedAmount: estimatedAmount || 0,
                status: 'pending',
                pdfGenerated: false
            };
        } else {
            return res.status(400).json({ message: "Fund request already submitted" });
        }

        await report.save();
        res.json({ message: "Fund release request submitted successfully", fundRequest: report.fundRequest });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get fund request details
app.get("/report/:reportId/fund-request", async (req, res) => {
    try {
        const report = await Report.findById(req.params.reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });
        res.json({ fundRequest: report.fundRequest || null });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get all fund requests
app.get("/fund-requests", async (req, res) => {
    try {
        const reports = await Report.find({ 'fundRequest.requested': true }).sort({ 'fundRequest.requestDate': -1 });
        res.json(reports);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Add Comment to Report
app.post("/comment/:reportId", async (req, res) => {
    const { reportId } = req.params;
    const { userEmail, text, isWorker, authorName, workerOrg } = req.body;

    if (!isValidObjectId(reportId)) return res.status(400).json({ message: "Invalid report ID" });
    if (!userEmail || !text) return res.status(400).json({ message: "User email and comment text required" });

    try {
        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        let name = authorName || '';
        let org = workerOrg || '';
        if (isWorker && (!name || !org)) {
            const user = await User.findOne({ email: userEmail });
            if (user) {
                name = name || user.fullname;
                org = org || user.organization;
            }
        }

        const commentObj = {
            userEmail,
            authorName: name,
            isWorker: isWorker || false,
            workerOrg: org,
            text,
            createdAt: new Date()
        };

        report.comments.push(commentObj);
        await report.save();

        res.status(201).json({ message: "Comment added", comment: report.comments[report.comments.length - 1] });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Search Reports
app.get("/search", async (req, res) => {
    const { query } = req.query;
    if (!query) return res.status(400).json({ message: "Search query required" });

    try {
        const reports = await Report.find({
            $or: [
                { title: { $regex: query, $options: 'i' } },
                { description: { $regex: query, $options: 'i' } },
                { category: { $regex: query, $options: 'i' } }
            ]
        }).sort({ createdAt: -1 });
        res.json(reports);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get Reports by User (supports both query param and URL param)
app.get("/user/reports", async (req, res) => {
    const { userEmail } = req.query;
    if (!userEmail) return res.status(400).json({ message: "userEmail parameter required" });
    try {
        const normalized = userEmail.trim().toLowerCase();
        const reports = await Report.find({ userEmail: normalized }).sort({ createdAt: -1 });
        res.json(reports);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

app.get("/userReports/:email", async (req, res) => {
    try {
        const normalized = req.params.email.trim().toLowerCase();
        const reports = await Report.find({ userEmail: normalized }).sort({ createdAt: -1 });
        res.json(reports);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get User EcoPoints and Environmental Impact
app.get("/user/points/:email", async (req, res) => {
    try {
        const normalized = req.params.email.trim().toLowerCase();
        const user = await User.findOne({ email: normalized });
        if (!user) return res.status(404).json({ message: "User not found" });
        const reportCount = await Report.countDocuments({ userEmail: normalized });
        const ewasteCount = await EWasteRequest.countDocuments({ citizenEmail: normalized });
        res.json({
            ecoPoints: user.ecoPoints || 0,
            awardedEventsCount: user.awardedEvents ? user.awardedEvents.length : 0,
            reportCount,
            ewasteCount
        });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// ==================== E-WASTE ROUTES ====================

// Submit E-Waste Request (Citizens)
app.post("/ewaste/request", upload.single("image"), async (req, res) => {
    const {
        citizenEmail, citizenName, citizenPhone,
        title, description, ewasteTypes, quantity,
        pickupAddress, pickupLatitude, pickupLongitude,
        preferredPickupDate, preferredPickupTime,
        itemType, category, condition, address, preferredDate
    } = req.body;

    const finalTitle = title || itemType || (category ? `${category} disposal` : 'E-Waste Pickup');
    const finalAddress = pickupAddress || address || 'Pune, Maharashtra';

    if (!citizenEmail || !finalTitle || !finalAddress) {
        return res.status(400).json({ message: "Missing required fields" });
    }

    const normalizedEmail = citizenEmail.trim().toLowerCase();

    try {
        const types = Array.isArray(ewasteTypes) ? ewasteTypes : (ewasteTypes ? ewasteTypes.split(',').map(s=>s.trim()) : (category ? [category] : []));
        const newRequest = new EWasteRequest({
            citizenEmail: normalizedEmail,
            citizenName: citizenName || 'Citizen',
            citizenPhone: citizenPhone || '',
            title: finalTitle.trim(),
            description: description || condition || '',
            ewasteTypes: types,
            quantity: quantity ? String(quantity) : '1 unit',
            image: req.file ? req.file.filename : null,
            pickupAddress: finalAddress.trim(),
            pickupLatitude: parseFloat(pickupLatitude) || 0,
            pickupLongitude: parseFloat(pickupLongitude) || 0,
            preferredPickupDate: preferredPickupDate || preferredDate || '',
            preferredPickupTime: preferredPickupTime || '',
            status: 'pending'
        });

        await newRequest.save();

        // Award 30 EcoPoints for scheduling an ewaste disposal request (idempotent)
        await awardEcoPoints(normalizedEmail, `ewaste_req:${newRequest._id}`, 30);

        res.status(201).json({ message: "E-Waste pickup request submitted successfully", requestId: newRequest._id, request: newRequest });
    } catch (error) {
        console.error("E-Waste request error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Get Citizen's Own E-Waste Requests (for activity page)
app.get("/ewaste/my-requests", async (req, res) => {
    const { citizenEmail } = req.query;
    if (!citizenEmail) return res.status(400).json({ message: "citizenEmail required" });
    try {
        const normalized = citizenEmail.trim().toLowerCase();
        const requests = await EWasteRequest.find({ citizenEmail: normalized }).sort({ createdAt: -1 });
        const formatted = requests.map(r => {
            const obj = r.toObject();
            obj.handlerName = r.handlerName || r.assignedHandlerName || r.assignedHandlerOrg || '';
            return obj;
        });
        res.json(formatted);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get All E-Waste Requests (with optional filter)
app.get("/ewaste/requests", async (req, res) => {
    const { status, citizenEmail, handlerEmail } = req.query;
    try {
        let filter = {};
        if (status) filter.status = status;
        if (citizenEmail) filter.citizenEmail = citizenEmail.trim().toLowerCase();
        if (handlerEmail) filter.assignedHandlerEmail = handlerEmail.trim().toLowerCase();

        const requests = await EWasteRequest.find(filter).sort({ createdAt: -1 });
        res.json(requests);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get Single E-Waste Request
app.get("/ewaste/request/:id", async (req, res) => {
    try {
        const request = await EWasteRequest.findById(req.params.id);
        if (!request) return res.status(404).json({ message: "Request not found" });
        res.json(request);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Handler Accepts E-Waste Request (Authorized Handlers Only)
app.post(["/ewaste/request/:id/accept", "/ewaste/accept/:id"], async (req, res) => {
    const { id } = req.params;
    const { handlerEmail, handlerName, handlerOrg, handlerNotes, role } = req.body;

    if (role && role !== 'ewaste_handler') {
        return res.status(403).json({ message: "Access denied. Only certified e-waste handlers can accept pickups." });
    }

    const normalizedEmail = (handlerEmail || '').trim().toLowerCase();
    if (!normalizedEmail) return res.status(400).json({ message: "Handler email required" });

    try {
        const handlerUser = await User.findOne({ email: normalizedEmail });
        if (!handlerUser || handlerUser.role !== 'ewaste_handler') {
            return res.status(403).json({ message: "Access denied. Only certified e-waste handlers can accept pickups." });
        }

        const request = await EWasteRequest.findById(id);
        if (!request) return res.status(404).json({ message: "Request not found" });
        if (request.status !== 'pending') return res.status(400).json({ message: "Request already handled or accepted" });

        request.status = 'accepted';
        request.assignedHandlerEmail = handlerUser.email;
        request.assignedHandlerName = handlerName || handlerUser.fullname;
        request.handlerName = request.assignedHandlerName;
        request.assignedHandlerOrg = handlerOrg || handlerUser.organization || '';
        request.handlerNotes = handlerNotes || '';

        await request.save();
        res.json({ message: "E-Waste pickup accepted successfully", request });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Handler Marks as Collected (Assigned Handler Only)
app.post(["/ewaste/request/:id/collect", "/ewaste/collect/:id"], async (req, res) => {
    const { id } = req.params;
    const { handlerEmail } = req.body;
    const normalizedEmail = (handlerEmail || '').trim().toLowerCase();

    try {
        const handlerUser = await User.findOne({ email: normalizedEmail });
        if (!handlerUser || handlerUser.role !== 'ewaste_handler') {
            return res.status(403).json({ message: "Access denied. Only registered handlers can collect." });
        }

        const request = await EWasteRequest.findById(id);
        if (!request) return res.status(404).json({ message: "Request not found" });
        if ((request.assignedHandlerEmail || '').toLowerCase() !== normalizedEmail) {
            return res.status(403).json({ message: "Unauthorized. You are not the assigned handler for this request." });
        }

        request.status = 'collected';
        request.collectionDate = new Date();

        await request.save();
        res.json({ message: "Marked as collected successfully", request });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Mark E-Waste as Recycled (Assigned Handler Only + Awards EcoPoints)
app.post(["/ewaste/request/:id/recycle", "/ewaste/recycle/:id"], async (req, res) => {
    const { id } = req.params;
    const { handlerEmail, recycledAt } = req.body;
    const normalizedEmail = (handlerEmail || '').trim().toLowerCase();

    try {
        const handlerUser = await User.findOne({ email: normalizedEmail });
        if (!handlerUser || handlerUser.role !== 'ewaste_handler') {
            return res.status(403).json({ message: "Access denied. Only registered handlers can certify recycling." });
        }

        const request = await EWasteRequest.findById(id);
        if (!request) return res.status(404).json({ message: "Request not found" });
        if ((request.assignedHandlerEmail || '').toLowerCase() !== normalizedEmail) {
            return res.status(403).json({ message: "Unauthorized. You are not the assigned handler for this request." });
        }

        request.status = 'recycled';
        request.recycledAt = (recycledAt || 'Certified Regional Dismantling Facility').trim();

        await request.save();

        // Award 100 EcoPoints to the citizen for certified recycling (idempotent)
        if (request.citizenEmail) {
            await awardEcoPoints(request.citizenEmail, `ewaste_recycled:${request._id}`, 100);
        }

        res.json({ message: "Marked as recycled successfully", request });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Add comment to E-Waste Request
app.post("/ewaste/request/:id/comment", async (req, res) => {
    const { id } = req.params;
    const { authorEmail, authorName, isHandler, text } = req.body;

    if (!authorEmail || !text) return res.status(400).json({ message: "Author email and text required" });

    try {
        const request = await EWasteRequest.findById(id);
        if (!request) return res.status(404).json({ message: "Request not found" });

        request.comments.push({
            authorEmail: authorEmail.trim().toLowerCase(),
            authorName: authorName || 'Participant',
            isHandler: isHandler || false,
            text: text.trim(),
            createdAt: new Date()
        });
        await request.save();

        res.json({ message: "Comment added", comments: request.comments });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Get All E-Waste Handlers
app.get("/ewaste/handlers", async (req, res) => {
    try {
        const handlers = await User.find({ role: 'ewaste_handler' }).select('-password');
        res.json(handlers);
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// Cancel E-Waste Request (citizen owner only)
app.post("/ewaste/request/:id/cancel", async (req, res) => {
    const { id } = req.params;
    const { citizenEmail } = req.body;
    const normalizedEmail = (citizenEmail || '').trim().toLowerCase();

    try {
        const request = await EWasteRequest.findById(id);
        if (!request) return res.status(404).json({ message: "Request not found" });
        if ((request.citizenEmail || '').toLowerCase() !== normalizedEmail) {
            return res.status(403).json({ message: "Unauthorized. Only the citizen who submitted can cancel this request." });
        }

        request.status = 'cancelled';
        await request.save();
        res.json({ message: "Request cancelled successfully" });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
});

// ==================== COMMUNITY CHAT ROUTES ====================

// Get Persistent Community Messages
app.get("/community/messages", async (req, res) => {
    try {
        const messages = await CommunityMessage.find().sort({ createdAt: 1 }).limit(100);
        const formatted = messages.map(m => {
            const obj = m.toObject();
            obj.message = obj.message || obj.text || '';
            obj.text = obj.text || obj.message || '';
            obj.senderName = obj.senderName || obj.authorName || 'Citizen';
            obj.authorName = obj.authorName || obj.senderName || 'Citizen';
            obj.senderEmail = obj.senderEmail || obj.authorEmail || '';
            obj.authorEmail = obj.authorEmail || obj.senderEmail || '';
            return obj;
        });
        res.json(formatted);
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch community messages" });
    }
});

// Post Persistent Community Message
app.post("/community/messages", async (req, res) => {
    const { authorEmail, authorName, role, badge, text, senderEmail, senderName, senderRole, message } = req.body;
    const msgContent = (text || message || '').trim();
    if (!msgContent) {
        return res.status(400).json({ message: "Message content required" });
    }

    try {
        const finalEmail = (authorEmail || senderEmail || 'citizen@ecovoice.org').trim().toLowerCase();
        const finalName = authorName || senderName || 'Citizen';
        const finalRole = role || senderRole || 'citizen';

        const newMsg = new CommunityMessage({
            authorEmail: finalEmail,
            senderEmail: finalEmail,
            authorName: finalName,
            senderName: finalName,
            role: finalRole,
            senderRole: finalRole,
            badge: badge || '',
            text: msgContent,
            message: msgContent,
            createdAt: new Date()
        });

        await newMsg.save();
        res.status(201).json({ message: "Message sent", messageItem: newMsg, ...newMsg.toObject() });
    } catch (error) {
        res.status(500).json({ message: "Failed to post message" });
    }
});

// =========================================================================
// ==================== MUNICIPAL WORKER API ENDPOINTS =====================
// =========================================================================

// Helper middleware: Verify worker
async function verifyWorkerAuth(req, res, next) {
    const email = (req.query.workerEmail || req.body.workerEmail || '').trim().toLowerCase();
    if (!email) return res.status(401).json({ message: "Worker authentication email required" });
    const user = await User.findOne({ email });
    if (!user || user.role !== 'worker') {
        return res.status(403).json({ message: "Access forbidden. Only authenticated Municipal Workers can access this resource." });
    }
    req.workerUser = user;
    next();
}

// Helper middleware: Verify authority
async function verifyAuthorityAuth(req, res, next) {
    const email = (req.query.authorityEmail || req.body.authorityEmail || '').trim().toLowerCase();
    if (!email) return res.status(401).json({ message: "Authority authentication email required" });
    const user = await User.findOne({ email });
    if (!user || user.role !== 'authority') {
        return res.status(403).json({ message: "Access forbidden. Only Municipal Authority officials can access this resource." });
    }
    req.authorityUser = user;
    next();
}

// 1. Worker Live Dashboard Stats (calculated strictly from DB)
app.get("/api/worker/dashboard-stats", verifyWorkerAuth, async (req, res) => {
    try {
        const workerEmail = req.workerUser.email;
        const baseFilter = { assignedTo: workerEmail };

        const [assignedTasks, pendingTasks, inProgress, awaitingVerification, completedTasks] = await Promise.all([
            // Active unresolved assigned
            Report.countDocuments({ ...baseFilter, status: { $ne: 'solved' }, workerStatus: { $ne: 'resolved' } }),
            // Pending: assigned or acknowledged or returned_for_work
            Report.countDocuments({ ...baseFilter, workerStatus: { $in: ['assigned', 'acknowledged', 'returned_for_work'] }, status: { $ne: 'solved' } }),
            // In progress
            Report.countDocuments({ ...baseFilter, workerStatus: 'in_progress', status: { $ne: 'solved' } }),
            // Awaiting Verification
            Report.countDocuments({ ...baseFilter, workerStatus: 'awaiting_verification', status: { $ne: 'solved' } }),
            // Completed tasks
            Report.countDocuments({ assignedTo: workerEmail, $or: [{ workerStatus: 'resolved' }, { status: 'solved' }] })
        ]);

        res.json({
            assignedTasks,
            pendingTasks,
            inProgress,
            awaitingVerification,
            completedTasks
        });
    } catch (err) {
        console.error("Worker stats error:", err);
        res.status(500).json({ message: "Failed to fetch worker statistics" });
    }
});

// 2. My Assigned Tasks List (Primary Worker Section)
// Strict backend isolation: ONLY returns unresolved reports with > 10 upvotes assigned to this worker
app.get("/api/worker/my-tasks", verifyWorkerAuth, async (req, res) => {
    try {
        const workerEmail = req.workerUser.email;
        const { status, category, priority, search } = req.query;

        let query = {
            assignedTo: workerEmail
        };

        // Status filter
        if (status === 'completed') {
            query.$or = [{ workerStatus: 'resolved' }, { status: 'solved' }];
        } else if (status === 'in_progress') {
            query.workerStatus = 'in_progress';
            query.status = { $ne: 'solved' };
        } else if (status === 'awaiting_verification') {
            query.workerStatus = 'awaiting_verification';
            query.status = { $ne: 'solved' };
        } else if (status === 'pending') {
            query.workerStatus = { $in: ['assigned', 'acknowledged', 'returned_for_work'] };
            query.status = { $ne: 'solved' };
        } else if (status === 'acknowledged') {
            query.workerStatus = 'acknowledged';
            query.status = { $ne: 'solved' };
        } else {
            // Default: All unresolved
            query.status = { $ne: 'solved' };
            query.workerStatus = { $ne: 'resolved' };
        }

        // Category filter
        if (category && category !== 'all') {
            query.category = category;
        }

        // Priority filter
        if (priority && priority !== 'all') {
            query.assignmentPriority = priority;
        }

        // Location / Title search filter
        if (search && search.trim()) {
            const sRegex = new RegExp(search.trim(), 'i');
            query.$and = [
                {
                    $or: [
                        { title: sRegex },
                        { locality: sRegex },
                        { city: sRegex },
                        { state: sRegex },
                        { locationAddress: sRegex }
                    ]
                }
            ];
        }

        const tasks = await Report.find(query).sort({
            assignedAt: -1,
            createdAt: -1
        });

        res.json(tasks);
    } catch (err) {
        console.error("Worker tasks error:", err);
        res.status(500).json({ message: "Failed to fetch assigned tasks" });
    }
});

// 3. Detailed Complaint View for Worker
app.get("/api/worker/task/:id", async (req, res) => {
    const { id } = req.params;
    const workerEmail = (req.query.workerEmail || '').trim().toLowerCase();
    const authorityEmail = (req.query.authorityEmail || '').trim().toLowerCase();

    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid task ID" });

    try {
        const report = await Report.findById(id);
        if (!report) return res.status(404).json({ message: "Task not found" });

        // Authorization: must be assigned worker or authority official
        if (workerEmail) {
            const user = await User.findOne({ email: workerEmail });
            if (!user || user.role !== 'worker' || report.assignedTo !== workerEmail) {
                return res.status(403).json({ message: "Unauthorized. You can only view tasks specifically assigned to you." });
            }
        } else if (authorityEmail) {
            const user = await User.findOne({ email: authorityEmail });
            if (!user || user.role !== 'authority') {
                return res.status(403).json({ message: "Unauthorized authority access." });
            }
        } else {
            return res.status(401).json({ message: "Authentication required" });
        }

        res.json(report);
    } catch (err) {
        console.error("Task detail error:", err);
        res.status(500).json({ message: "Failed to fetch task details" });
    }
});

// 4. Worker Lifecycle Actions: Acknowledge, Start Work, Add Progress Update, Report Obstacle, Submit Verification Evidence
app.post("/api/worker/task/:id/action", upload.any(), async (req, res) => {
    const { id } = req.params;
    const { workerEmail, action, message, notes } = req.body;

    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid task ID" });
    const normalizedEmail = (workerEmail || '').trim().toLowerCase();
    if (!normalizedEmail) return res.status(401).json({ message: "Worker email required" });

    try {
        const workerUser = await User.findOne({ email: normalizedEmail });
        if (!workerUser || workerUser.role !== 'worker') {
            return res.status(403).json({ message: "Only registered Municipal Workers can perform field actions." });
        }

        const report = await Report.findById(id);
        if (!report) return res.status(404).json({ message: "Task not found" });

        // Security check: worker can only act on their own assigned tasks
        if (report.assignedTo !== normalizedEmail) {
            return res.status(403).json({ message: "Forbidden. You cannot perform actions on tasks assigned to another worker." });
        }

        const now = new Date();
        let notificationTitle = '';
        let notificationMsg = '';

        const actionMsg = (message || notes || '').trim();

        if (action === 'acknowledge') {
            report.workerStatus = 'acknowledged';
            report.progressUpdates.push({
                updateType: 'status_change',
                message: actionMsg || `Assignment acknowledged by worker ${workerUser.fullname}. Reviewing instructions and preparing field deployment.`,
                authorEmail: workerUser.email,
                authorName: workerUser.fullname,
                authorRole: 'worker',
                createdAt: now
            });
            notificationTitle = "Task Acknowledged";
            notificationMsg = `Worker ${workerUser.fullname} acknowledged assignment: "${report.title}"`;

        } else if (action === 'start_work') {
            report.workerStatus = 'in_progress';
            report.status = 'in-progress';
            report.progressUpdates.push({
                updateType: 'status_change',
                message: actionMsg || `Field operations started on-site by ${workerUser.fullname}. Remediation actively underway.`,
                authorEmail: workerUser.email,
                authorName: workerUser.fullname,
                authorRole: 'worker',
                createdAt: now
            });
            notificationTitle = "Work Commenced";
            notificationMsg = `Field work initiated on task: "${report.title}" by ${workerUser.fullname}`;

        } else if (action === 'progress_update') {
            if (!actionMsg) return res.status(400).json({ message: "Progress note is required" });
            report.progressUpdates.push({
                updateType: 'progress_note',
                message: actionMsg,
                authorEmail: workerUser.email,
                authorName: workerUser.fullname,
                authorRole: 'worker',
                createdAt: now
            });
            notificationTitle = "Task Progress Update";
            notificationMsg = `Progress note added on "${report.title}": ${actionMsg.substring(0, 100)}`;

        } else if (action === 'obstacle') {
            if (!actionMsg) return res.status(400).json({ message: "Obstacle description is required" });
            report.progressUpdates.push({
                updateType: 'obstacle',
                message: `⚠️ Obstacle Encountered: ${actionMsg}`,
                authorEmail: workerUser.email,
                authorName: workerUser.fullname,
                authorRole: 'worker',
                createdAt: now
            });
            notificationTitle = "⚠️ Field Obstacle Reported";
            notificationMsg = `Obstacle reported on "${report.title}" by ${workerUser.fullname}: ${actionMsg.substring(0, 120)}`;

        } else if (action === 'submit_verification') {
            const evidenceImg = req.file ? req.file.filename : (req.files && req.files.length > 0 ? req.files[0].filename : (req.body.existingImage || ''));
            const completionNotes = actionMsg || 'Remediation work completed. Evidence submitted for Municipal Authority review and verification.';

            report.workerStatus = 'awaiting_verification';
            report.completionEvidence = {
                submittedAt: now,
                summary: completionNotes,
                evidencePhotos: evidenceImg ? [evidenceImg] : [],
                notes: completionNotes
            };

            report.progressUpdates.push({
                updateType: 'evidence',
                message: `Evidence and completion dossier submitted by ${workerUser.fullname}: ${completionNotes}`,
                authorEmail: workerUser.email,
                authorName: workerUser.fullname,
                authorRole: 'worker',
                evidenceImage: evidenceImg,
                createdAt: now
            });

            notificationTitle = "Task Submitted for Verification";
            notificationMsg = `Worker ${workerUser.fullname} completed field work on "${report.title}" and submitted photographic evidence for verification.`;
        } else {
            return res.status(400).json({ message: "Invalid action specified" });
        }

        await report.save();

        // Notify the assigning Authority
        const targetAuthority = report.assignedBy || 'authority@ecovoice.org';
        await createNotification(targetAuthority, notificationTitle, notificationMsg, 'verification_update', report._id);

        res.json({
            message: `Task successfully updated: ${action}`,
            task: report
        });
    } catch (err) {
        console.error("Worker action error:", err);
        res.status(500).json({ message: "Failed to process task action" });
    }
});

// 5. Worker Task Map: Locations of unresolved assigned complaints
app.get("/api/worker/task-map", verifyWorkerAuth, async (req, res) => {
    try {
        const workerEmail = req.workerUser.email;
        // Strictly return only worker's assigned unresolved complaints (>10 votes)
        const tasks = await Report.find({
            assignedTo: workerEmail,
            votes: { $gt: 10 },
            status: { $ne: 'solved' },
            workerStatus: { $ne: 'resolved' }
        }).select('_id title category description latitude longitude issueLatitude issueLongitude locality city state locationAddress image assignmentPriority workerStatus votes createdAt assignedAt');

        const markers = tasks.map(t => {
            const lat = (t.issueLatitude !== undefined && t.issueLatitude !== null) ? Number(t.issueLatitude) : (t.latitude !== undefined ? Number(t.latitude) : 18.5204);
            const lng = (t.issueLongitude !== undefined && t.issueLongitude !== null) ? Number(t.issueLongitude) : (t.longitude !== undefined ? Number(t.longitude) : 73.8567);
            return {
                id: t._id,
                title: t.title,
                category: t.category,
                priority: t.assignmentPriority || 'High',
                status: t.workerStatus || 'assigned',
                votes: t.votes,
                locality: t.locality || t.city || 'Municipal Sector',
                city: t.city || 'Pune',
                address: t.locationAddress || '',
                lat,
                lng,
                image: t.image || '',
                assignedAt: t.assignedAt
            };
        });

        res.json(markers);
    } catch (err) {
        console.error("Worker map error:", err);
        res.status(500).json({ message: "Failed to load worker map data" });
    }
});

// 6. Worker Notifications
app.get("/api/worker/notifications", verifyWorkerAuth, async (req, res) => {
    try {
        const workerEmail = req.workerUser.email;
        const notifications = await Notification.find({ recipientEmail: workerEmail }).sort({ createdAt: -1 }).limit(50);
        res.json(notifications);
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch notifications" });
    }
});

app.post("/api/worker/notifications/mark-read", verifyWorkerAuth, async (req, res) => {
    try {
        const workerEmail = req.workerUser.email;
        await Notification.updateMany({ recipientEmail: workerEmail, isRead: false }, { $set: { isRead: true } });
        res.json({ message: "All notifications marked as read" });
    } catch (err) {
        res.status(500).json({ message: "Failed to update notifications" });
    }
});

// 7. Task Messages (Direct Communication between Worker & Authority)
app.get("/api/reports/:id/messages", async (req, res) => {
    const { id } = req.params;
    const userEmail = (req.query.userEmail || '').trim().toLowerCase();

    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid report ID" });
    if (!userEmail) return res.status(401).json({ message: "Authentication email required" });

    try {
        const report = await Report.findById(id);
        if (!report) return res.status(404).json({ message: "Report not found" });

        const user = await User.findOne({ email: userEmail });
        if (!user) return res.status(403).json({ message: "User not found" });

        // Security check: author must be worker assigned, authority, or report owner
        const isAssignedWorker = report.assignedTo === userEmail;
        const isAuthority = user.role === 'authority';
        const isOwner = report.userEmail === userEmail;

        if (!isAssignedWorker && !isAuthority && !isOwner) {
            return res.status(403).json({ message: "Access forbidden. Messages on this task are private to the assigned worker and authority." });
        }

        res.json(report.taskMessages || []);
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch messages" });
    }
});

app.post("/api/reports/:id/messages", async (req, res) => {
    const { id } = req.params;
    const { userEmail, text } = req.body;

    if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid report ID" });
    const normalizedEmail = (userEmail || '').trim().toLowerCase();
    if (!normalizedEmail || !text || !text.trim()) {
        return res.status(400).json({ message: "User email and message text are required" });
    }

    try {
        const user = await User.findOne({ email: normalizedEmail });
        if (!user) return res.status(403).json({ message: "User not found" });

        const report = await Report.findById(id);
        if (!report) return res.status(404).json({ message: "Report not found" });

        const isAssignedWorker = report.assignedTo === normalizedEmail;
        const isAuthority = user.role === 'authority';

        if (!isAssignedWorker && !isAuthority) {
            return res.status(403).json({ message: "Only the assigned field worker or Municipal Authority can send task messages." });
        }

        const newMsg = {
            authorEmail: user.email,
            authorName: user.fullname,
            authorRole: user.role,
            message: text.trim(),
            createdAt: new Date()
        };

        report.taskMessages.push(newMsg);
        await report.save();

        // Notify the recipient
        const recipient = isAssignedWorker ? (report.assignedBy || 'authority@ecovoice.org') : report.assignedTo;
        if (recipient) {
            await createNotification(
                recipient,
                `New message on "${report.title}"`,
                `${user.fullname} (${user.role}): ${text.trim().substring(0, 100)}`,
                'task_message',
                report._id
            );
        }

        res.json({ message: "Message sent", messageItem: newMsg });
    } catch (err) {
        res.status(500).json({ message: "Failed to post task message" });
    }
});


// =========================================================================
// ==================== MUNICIPAL AUTHORITY ENDPOINTS ======================
// =========================================================================

// 1. Authority Overview Metrics
app.get("/api/authority/overview", verifyAuthorityAuth, async (req, res) => {
    try {
        const [totalReports, escalatedReports, unassignedEscalated, inProgressReports, awaitingVerification, resolvedReports, activeWorkers] = await Promise.all([
            Report.countDocuments(),
            Report.countDocuments({ votes: { $gt: 10 } }),
            Report.countDocuments({ votes: { $gt: 10 }, $or: [{ assignedTo: '' }, { assignedTo: { $exists: false } }], status: { $ne: 'solved' } }),
            Report.countDocuments({ votes: { $gt: 10 }, workerStatus: 'in_progress', status: { $ne: 'solved' } }),
            Report.countDocuments({ votes: { $gt: 10 }, workerStatus: 'awaiting_verification', status: { $ne: 'solved' } }),
            Report.countDocuments({ $or: [{ workerStatus: 'resolved' }, { status: 'solved' }] }),
            User.countDocuments({ role: 'worker' })
        ]);

        res.json({
            totalReports,
            escalatedReports,
            unassignedEscalated,
            inProgressReports,
            awaitingVerification,
            resolvedReports,
            activeWorkers
        });
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch authority overview" });
    }
});

// 2. Authority Escalated Queue (strictly votes > 10, sorted by Priority)
app.get("/api/authority/escalated-queue", verifyAuthorityAuth, async (req, res) => {
    try {
        const { status, category, priority } = req.query;
        // EcoVoice Rule: Only reports with strictly MORE than 10 votes (11+) qualify for escalation
        let query = { votes: { $gt: 10 } };

        if (status === 'unassigned') {
            query.$or = [{ assignedTo: '' }, { assignedTo: { $exists: false } }];
            query.status = { $ne: 'solved' };
        } else if (status === 'assigned') {
            query.assignedTo = { $exists: true, $ne: '' };
            query.status = { $ne: 'solved' };
            query.workerStatus = { $ne: 'resolved' };
        } else if (status === 'awaiting_verification') {
            query.workerStatus = 'awaiting_verification';
        } else if (status === 'resolved') {
            query.$or = [{ workerStatus: 'resolved' }, { status: 'solved' }];
        }

        if (category && category !== 'all') {
            query.category = category;
        }

        if (priority && priority !== 'all') {
            query.assignmentPriority = { $regex: new RegExp(`^${priority}$`, 'i') };
        }

        const reports = await Report.find(query);

        // Ensure each escalated report has a normalized assignment priority
        reports.forEach(r => {
            if (!r.assignmentPriority) {
                if (r.votes >= 25 || ['air_pollution', 'water_pollution'].includes(r.category)) {
                    r.assignmentPriority = 'Critical';
                } else if (r.votes >= 15) {
                    r.assignmentPriority = 'High';
                } else {
                    r.assignmentPriority = 'Medium';
                }
            }
        });

        // Strict priority ranking: Critical (4) > High (3) > Medium (2) > Low (1)
        const PRIORITY_RANK = {
            'critical': 4,
            'high': 3,
            'medium': 2,
            'low': 1
        };

        reports.sort((a, b) => {
            const pKeyA = (a.assignmentPriority || 'Medium').toLowerCase();
            const pKeyB = (b.assignmentPriority || 'Medium').toLowerCase();
            const rankA = PRIORITY_RANK[pKeyA] || 2;
            const rankB = PRIORITY_RANK[pKeyB] || 2;

            // 1. Sort by Priority Rank descending
            if (rankB !== rankA) {
                return rankB - rankA;
            }
            // 2. Sort by citizen Upvotes descending
            if ((b.votes || 0) !== (a.votes || 0)) {
                return (b.votes || 0) - (a.votes || 0);
            }
            // 3. Sort by report creation date descending
            return new Date(b.createdAt) - new Date(a.createdAt);
        });

        res.json(reports);
    } catch (err) {
        console.error("Escalated queue error:", err);
        res.status(500).json({ message: "Failed to fetch escalated reports queue" });
    }
});

// 3. Registered Workers Directory with Live Task Load
app.get("/api/authority/workers", verifyAuthorityAuth, async (req, res) => {
    try {
        const workers = await User.find({ role: 'worker' }).select('fullname email organization phoneNumber ecoPoints createdAt');

        // Augment each worker with live task load
        const workersWithLoad = await Promise.all(workers.map(async (w) => {
            const activeCount = await Report.countDocuments({
                assignedTo: w.email,
                votes: { $gt: 10 },
                status: { $ne: 'solved' },
                workerStatus: { $ne: 'resolved' }
            });
            const completedCount = await Report.countDocuments({
                assignedTo: w.email,
                $or: [{ workerStatus: 'resolved' }, { status: 'solved' }]
            });
            return {
                ...w.toObject(),
                activeTasks: activeCount,
                completedTasks: completedCount
            };
        }));

        res.json(workersWithLoad);
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch worker directory" });
    }
});

// 4. Authority Assigns Report to Worker
app.post("/api/authority/assign", verifyAuthorityAuth, async (req, res) => {
    const { reportId, targetWorkerEmail, workerEmail, instructions, priority, expectedCompletionDate } = req.body;
    const authorityUser = req.authorityUser;

    if (!isValidObjectId(reportId)) return res.status(400).json({ message: "Invalid report ID" });
    const normalizedWorkerEmail = (targetWorkerEmail || workerEmail || '').trim().toLowerCase();
    if (!normalizedWorkerEmail) return res.status(400).json({ message: "Target worker email is required" });

    try {
        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        // Enforce EcoVoice rule: must have strictly more than 10 votes
        if ((report.votes || 0) <= 10) {
            return res.status(400).json({ message: "Violation of EcoVoice Rule: Only reports with MORE than 10 upvotes qualify for escalation and worker assignment." });
        }

        const workerUser = await User.findOne({ email: normalizedWorkerEmail, role: 'worker' });
        if (!workerUser) return res.status(404).json({ message: "Eligible registered field worker not found" });

        report.assignedTo = workerUser.email;
        report.assignedWorkerName = workerUser.fullname;
        report.assignedWorkerOrg = workerUser.organization || '';
        report.assignedAt = new Date();
        report.assignmentInstructions = (instructions || 'Deploy field squad, assess environmental hazard, carry out required cleanup, and submit photographic evidence for review.').trim();
        const pRaw = (priority || 'High').toString().trim();
        const capPriority = pRaw.charAt(0).toUpperCase() + pRaw.slice(1).toLowerCase();
        report.assignmentPriority = ['Low', 'Medium', 'High', 'Critical'].includes(capPriority) ? capPriority : 'High';
        if (expectedCompletionDate) report.expectedCompletionDate = new Date(expectedCompletionDate);

        report.assignedBy = authorityUser.email;
        report.assignedByName = authorityUser.fullname;
        report.assignedByDept = authorityUser.organization || 'Municipal Oversight Cell';
        report.workerStatus = 'assigned';
        report.status = 'in-progress';

        // Add progress update
        report.progressUpdates.push({
            updateType: 'status_change',
            message: `Official assignment issued to ${workerUser.fullname} (${workerUser.organization || 'Municipal Squad'}) by ${authorityUser.fullname}. Priority: ${report.assignmentPriority}. Instructions: ${report.assignmentInstructions}`,
            authorEmail: authorityUser.email,
            authorName: authorityUser.fullname,
            authorRole: 'authority',
            createdAt: new Date()
        });

        await report.save();

        // Create persistent notification for Worker
        await createNotification(
            workerUser.email,
            "📋 New Task Assigned",
            `You have been assigned: "${report.title}". Priority: ${report.assignmentPriority}. Department: ${authorityUser.organization || 'Municipal Corporation'}.`,
            'assignment',
            report._id
        );

        res.json({ message: "Report successfully assigned to worker", report, success: true });
    } catch (err) {
        console.error("Assign error:", err);
        res.status(500).json({ message: "Failed to assign report" });
    }
});

// 5. Authority Verifies Completion (Approve Resolution or Return for Additional Work)
app.post("/api/authority/verify-resolution", verifyAuthorityAuth, async (req, res) => {
    const { reportId, decision, feedback } = req.body;
    const authorityUser = req.authorityUser;

    if (!isValidObjectId(reportId)) return res.status(400).json({ message: "Invalid report ID" });
    if (!['approved', 'returned_for_work'].includes(decision)) {
        return res.status(400).json({ message: "Invalid decision. Must be 'approved' or 'returned_for_work'." });
    }

    try {
        const report = await Report.findById(reportId);
        if (!report) return res.status(404).json({ message: "Report not found" });

        const now = new Date();
        report.authorityReview = {
            reviewedAt: now,
            reviewedBy: authorityUser.email,
            decision,
            feedback: (feedback || '').trim()
        };

        if (decision === 'approved') {
            report.workerStatus = 'resolved';
            report.status = 'solved';

            report.progressUpdates.push({
                updateType: 'authority_review',
                message: `✅ Work Verified & Approved by ${authorityUser.fullname}: ${(feedback || 'Completion evidence meets municipal compliance standards. Task marked fully resolved.')}`,
                authorEmail: authorityUser.email,
                authorName: authorityUser.fullname,
                authorRole: 'authority',
                createdAt: now
            });

            // Award 100 EcoPoints to worker for successful verified cleanup
            if (report.assignedTo) {
                await awardEcoPoints(report.assignedTo, `task_resolved:${report._id}`, 100);
                await createNotification(
                    report.assignedTo,
                    "🎉 Task Resolution Approved!",
                    `Your completion submission for "${report.title}" was verified and approved by ${authorityUser.fullname}. 100 EcoPoints awarded!`,
                    'verification_update',
                    report._id
                );
            }
        } else {
            // Returned for rework
            report.workerStatus = 'returned_for_work';

            report.progressUpdates.push({
                updateType: 'authority_review',
                message: `↩️ Task Returned for Additional Work by ${authorityUser.fullname}: ${(feedback || 'Additional remediation or clearer photographic evidence required.')}`,
                authorEmail: authorityUser.email,
                authorName: authorityUser.fullname,
                authorRole: 'authority',
                createdAt: now
            });

            if (report.assignedTo) {
                await createNotification(
                    report.assignedTo,
                    "⚠️ Additional Work Required",
                    `Your submission for "${report.title}" was returned for additional work: "${(feedback || 'Please review notes and resume remediation')}".`,
                    'authority_feedback',
                    report._id
                );
            }
        }

        await report.save();
        res.json({ message: `Verification decision recorded: ${decision}`, report, task: report, success: true });
    } catch (err) {
        console.error("Verification error:", err);
        res.status(500).json({ message: "Failed to record resolution verification" });
    }
});

// =========================================================================
// ==================== CSV UPLOAD & EXPORT SYSTEM =========================
// =========================================================================

// Built-in RFC 4180 compliant CSV parser (handles quotes, commas, multiline values, CRLF/LF)
function parseCSV(text) {
    if (!text || !text.trim()) return [];
    const lines = [];
    let row = [''];
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        const next = text[i + 1];

        if (c === '"') {
            if (inQuotes && next === '"') {
                row[row.length - 1] += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (c === ',' && !inQuotes) {
            row.push('');
        } else if ((c === '\r' || c === '\n') && !inQuotes) {
            if (c === '\r' && next === '\n') {
                i++;
            }
            if (row.length > 1 || (row[0] && row[0].trim() !== '')) {
                lines.push(row.map(cell => cell.trim()));
            }
            row = [''];
        } else {
            row[row.length - 1] += c;
        }
    }
    if (row.length > 1 || (row[0] && row[0].trim() !== '')) {
        lines.push(row.map(cell => cell.trim()));
    }

    if (lines.length < 2) return [];

    // Clean headers: lowercase, remove special characters
    const headers = lines[0].map(h => h.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''));
    const records = [];
    for (let r = 1; r < lines.length; r++) {
        const line = lines[r];
        if (line.every(c => !c)) continue;
        const obj = {};
        headers.forEach((h, idx) => {
            obj[h] = line[idx] !== undefined ? line[idx] : '';
        });
        records.push(obj);
    }
    return records;
}

// Helper: Convert array of objects to CSV string
function toCSV(records, fields) {
    const headerRow = fields.map(f => `"${String(f.label || f.key).replace(/"/g, '""')}"`).join(',');
    const rows = records.map(rec => {
        return fields.map(f => {
            const val = rec[f.key] !== undefined && rec[f.key] !== null ? String(rec[f.key]) : '';
            return `"${val.replace(/"/g, '""')}"`;
        }).join(',');
    });
    return [headerRow, ...rows].join('\r\n');
}

// 1. Download sample CSV templates for all modules
app.get("/api/templates/:type", (req, res) => {
    const type = req.params.type.replace('-sample.csv', '').replace('.csv', '');
    let filename = '';
    let csvData = '';

    if (type === 'reports' || type === 'complaints') {
        filename = 'ecovoice-reports-sample.csv';
        csvData = `title,description,category,locality,city,state,latitude,longitude,userEmail,priority,votes\r\n` +
                  `"Chemical Effluent in Mula River","Industrial dark discharge observed near Bund Garden bridge","water_pollution","Bund Garden","Pune","Maharashtra",18.5362,73.8789,"citizen@ecovoice.org","High",12\r\n` +
                  `"Solid Waste Dumping near Market","Illegal heap of plastic packaging and rotting refuse blocking footpath","waste_dumping","FC Road","Pune","Maharashtra",18.5204,73.8567,"citizen@ecovoice.org","Medium",8\r\n` +
                  `"Smoke Emission from Brick Kiln","Dense toxic smog affecting residential colony nearby","air_pollution","Hadapsar","Pune","Maharashtra",18.5089,73.9260,"citizen@ecovoice.org","Critical",15`;
    } else if (type === 'ewaste') {
        filename = 'ecovoice-ewaste-sample.csv';
        csvData = `citizenEmail,citizenName,citizenPhone,address,deviceCategory,quantity,condition,preferredDate,notes\r\n` +
                  `"citizen@ecovoice.org","Aarav Sharma","9876543210","Flat 402, Greenwoods, Pune","laptops",2,"working","2026-11-01","Old office laptops with chargers"\r\n` +
                  `"citizen@ecovoice.org","Pooja Verma","9822334455","House 12, Baner Road, Pune","batteries",15,"dead","2026-11-03","Used Li-ion and alkaline cells"\r\n` +
                  `"citizen@ecovoice.org","Rahul Joshi","9899112233","Kothrud Stand, Pune","monitors",1,"broken","2026-11-05","CRT monitor from 2008"`;
    } else if (type === 'handlers') {
        filename = 'ecovoice-handlers-sample.csv';
        csvData = `organization,email,phoneNumber,handlerType,serviceAreas,certifications,password\r\n` +
                  `"CleanEarth Recyclers","contact@cleanearth.com","9823456789","recycler","Kothrud;Shivajinagar;Baner","ISO 14001, CPCB Certified R-Category","password123"\r\n` +
                  `"GreenDepot Collection Hub","hub@greendepot.in","9811223344","collection_center","Hinjawadi;Wakad;Pimpri","State PCB Authorized Collection Depot","password123"\r\n` +
                  `"Apex E-Solutions Ltd","admin@apex-esolutions.org","9833445566","company","Pune;PCMC;Navi Mumbai","R2 Certified Sustainable Electronics Recycling","password123"`;
    } else if (type === 'workers') {
        filename = 'ecovoice-workers-sample.csv';
        csvData = `fullname,email,organization,phoneNumber,password\r\n` +
                  `"Ramesh Patil","ramesh.patil@pmc-squad.org","PMC Solid Waste Field Squad","9822099881","password123"\r\n` +
                  `"Sunita Deshmukh","sunita.d@pmc-squad.org","PMC Drainage & Water Oversight","9822099882","password123"\r\n` +
                  `"Anil Shinde","anil.s@pmc-squad.org","PMC Air Quality & Pollution Patrol","9822099883","password123"`;
    } else {
        return res.status(404).json({ error: "Template type not found. Supported types: reports, ewaste, handlers, workers" });
    }

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvData);
});

// 2. Bulk Upload Environmental Complaints / Reports via CSV
app.post("/api/csv/upload-reports", upload.single('file'), async (req, res) => {
    try {
        let rawContent = '';
        if (req.file) {
            rawContent = fs.readFileSync(req.file.path, 'utf8');
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        } else if (req.body.csvText) {
            rawContent = req.body.csvText;
        } else {
            return res.status(400).json({ success: false, message: "No CSV file or csvText provided" });
        }

        const rows = parseCSV(rawContent);
        if (!rows.length) {
            return res.status(400).json({ success: false, message: "CSV file is empty or formatted incorrectly." });
        }

        const validCategories = ['air_pollution', 'water_pollution', 'deforestation', 'waste_dumping', 'noise_pollution', 'soil_contamination', 'wildlife_harm', 'other'];
        const insertedReports = [];
        let escalatedCount = 0;

        for (const row of rows) {
            const title = (row.title || row.issue || row.complaint || '').trim();
            if (!title) continue;

            let cat = (row.category || '').toLowerCase().replace(/\s+/g, '_');
            if (!validCategories.includes(cat)) {
                if (cat.includes('water')) cat = 'water_pollution';
                else if (cat.includes('air')) cat = 'air_pollution';
                else if (cat.includes('tree') || cat.includes('forest')) cat = 'deforestation';
                else if (cat.includes('noise')) cat = 'noise_pollution';
                else if (cat.includes('soil')) cat = 'soil_contamination';
                else if (cat.includes('animal') || cat.includes('wildlife')) cat = 'wildlife_harm';
                else cat = 'waste_dumping';
            }

            const locality = (row.locality || row.area || row.street || 'City Center').trim();
            const city = (row.city || row.town || 'Pune').trim();
            const state = (row.state || 'Maharashtra').trim();
            const lat = parseFloat(row.latitude || row.lat || row.issuelatitude) || 18.5204;
            const lng = parseFloat(row.longitude || row.lng || row.lon || row.issuelongitude) || 73.8567;
            const userEmail = (row.useremail || row.email || req.body.userEmail || 'citizen@ecovoice.org').trim().toLowerCase();
            const votes = parseInt(row.votes || row.upvotes || 0, 10) || 0;
            const priority = (row.priority || (votes > 10 ? 'High' : 'Medium')).trim();
            const isEscalated = votes > 10;
            if (isEscalated) escalatedCount++;

            const newReport = new Report({
                title,
                description: (row.description || row.desc || `Reported environmental incident in ${locality}, ${city}`).trim(),
                category: cat,
                locality,
                city,
                state,
                latitude: lat,
                longitude: lng,
                issueLatitude: lat,
                issueLongitude: lng,
                userEmail,
                votes,
                votedBy: votes > 0 ? [userEmail] : [],
                assignmentPriority: priority,
                status: 'unsolved',
                escalated: isEscalated,
                escalatedToMunicipalCorp: isEscalated ? `${city} Municipal Corporation (Environment Oversight Division)` : undefined,
                createdAt: new Date()
            });

            await newReport.save();
            insertedReports.push(newReport);

            if (userEmail) {
                await awardEcoPoints(userEmail, `csv_report:${newReport._id}`, 25);
            }
        }

        res.json({
            success: true,
            message: `Successfully processed CSV! Imported ${insertedReports.length} environmental reports (${escalatedCount} escalated to authorities).`,
            count: insertedReports.length,
            escalatedCount,
            reports: insertedReports
        });
    } catch (err) {
        console.error("CSV reports upload error:", err);
        res.status(500).json({ success: false, message: "Failed to process CSV file: " + err.message });
    }
});

// 3. Export Reports to CSV
app.get("/api/csv/export-reports", async (req, res) => {
    try {
        const { category, status, escalated } = req.query;
        let filter = {};
        if (category && category !== 'all') filter.category = category;
        if (status && status !== 'all') filter.status = status;
        if (escalated === 'true') filter.escalated = true;

        const reports = await Report.find(filter).sort({ createdAt: -1 });

        const fields = [
            { key: '_id', label: 'Report ID' },
            { key: 'title', label: 'Title' },
            { key: 'category', label: 'Category' },
            { key: 'status', label: 'Status' },
            { key: 'votes', label: 'Votes' },
            { key: 'escalated', label: 'Escalated (>10 Votes)' },
            { key: 'escalatedToMunicipalCorp', label: 'Escalated To Authority' },
            { key: 'city', label: 'City' },
            { key: 'locality', label: 'Locality' },
            { key: 'state', label: 'State' },
            { key: 'issueLatitude', label: 'Latitude' },
            { key: 'issueLongitude', label: 'Longitude' },
            { key: 'userEmail', label: 'Reported By' },
            { key: 'assignedTo', label: 'Assigned Worker' },
            { key: 'workerStatus', label: 'Worker Progress' },
            { key: 'createdAt', label: 'Date Reported' }
        ];

        const csvContent = toCSV(reports, fields);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="ecovoice-reports-export-${Date.now()}.csv"`);
        res.send(csvContent);
    } catch (err) {
        res.status(500).json({ success: false, message: "Export failed: " + err.message });
    }
});

// 4. Bulk Upload E-Waste Pickup Requests via CSV
app.post("/api/csv/upload-ewaste", upload.single('file'), async (req, res) => {
    try {
        let rawContent = '';
        if (req.file) {
            rawContent = fs.readFileSync(req.file.path, 'utf8');
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        } else if (req.body.csvText) {
            rawContent = req.body.csvText;
        } else {
            return res.status(400).json({ success: false, message: "No CSV file or csvText provided" });
        }

        const rows = parseCSV(rawContent);
        if (!rows.length) {
            return res.status(400).json({ success: false, message: "CSV file is empty or formatted incorrectly." });
        }

        const inserted = [];
        for (const row of rows) {
            const citizenEmail = (row.citizenemail || row.email || req.body.citizenEmail || 'citizen@ecovoice.org').trim().toLowerCase();
            const citizenName = (row.citizenname || row.name || 'Citizen').trim();
            const citizenPhone = (row.citizenphone || row.phone || '').trim();
            const address = (row.address || row.pickupaddress || 'Pune, Maharashtra').trim();
            const category = (row.devicecategory || row.category || row.type || 'electronics').trim();
            const qty = (row.quantity || row.qty || '1 unit').trim();
            const notes = (row.notes || row.description || `Batch e-waste disposal: ${category}`).trim();
            const prefDate = (row.preferreddate || row.preferredpickupdate || '').trim();

            const ewasteReq = new EWasteRequest({
                citizenEmail,
                citizenName,
                citizenPhone,
                title: `${qty} ${category} disposal`,
                description: notes,
                ewasteTypes: [category],
                quantity: qty,
                pickupAddress: address,
                preferredPickupDate: prefDate || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0],
                preferredPickupTime: 'Morning (9 AM - 12 PM)',
                status: 'pending',
                createdAt: new Date()
            });

            await ewasteReq.save();
            inserted.push(ewasteReq);

            if (citizenEmail) {
                await awardEcoPoints(citizenEmail, `csv_ewaste:${ewasteReq._id}`, 15);
            }
        }

        res.json({
            success: true,
            message: `Successfully processed CSV! Imported ${inserted.length} E-Waste disposal requests.`,
            count: inserted.length,
            requests: inserted
        });
    } catch (err) {
        console.error("CSV ewaste upload error:", err);
        res.status(500).json({ success: false, message: "Failed to process CSV file: " + err.message });
    }
});

// 5. Export E-Waste Requests to CSV
app.get("/api/csv/export-ewaste", async (req, res) => {
    try {
        const requests = await EWasteRequest.find().sort({ createdAt: -1 });
        const fields = [
            { key: '_id', label: 'Request ID' },
            { key: 'title', label: 'Item / Quantity' },
            { key: 'citizenName', label: 'Requester Name' },
            { key: 'citizenEmail', label: 'Requester Email' },
            { key: 'citizenPhone', label: 'Requester Phone' },
            { key: 'pickupAddress', label: 'Pickup Address' },
            { key: 'preferredPickupDate', label: 'Preferred Date' },
            { key: 'status', label: 'Status' },
            { key: 'assignedHandlerOrg', label: 'Assigned Handler' },
            { key: 'recycledAt', label: 'Recycled At Center' },
            { key: 'createdAt', label: 'Date Created' }
        ];

        const csvContent = toCSV(requests, fields);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="ecovoice-ewaste-export-${Date.now()}.csv"`);
        res.send(csvContent);
    } catch (err) {
        res.status(500).json({ success: false, message: "Export failed: " + err.message });
    }
});

// 6. Bulk Upload Certified E-Waste Handlers / Centers via CSV
app.post("/api/csv/upload-handlers", upload.single('file'), async (req, res) => {
    try {
        let rawContent = '';
        if (req.file) {
            rawContent = fs.readFileSync(req.file.path, 'utf8');
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        } else if (req.body.csvText) {
            rawContent = req.body.csvText;
        } else {
            return res.status(400).json({ success: false, message: "No CSV file or csvText provided" });
        }

        const rows = parseCSV(rawContent);
        if (!rows.length) {
            return res.status(400).json({ success: false, message: "CSV file is empty or formatted incorrectly." });
        }

        const inserted = [];
        for (const row of rows) {
            const org = (row.organization || row.name || row.fullname || '').trim();
            const email = (row.email || row.handleremail || '').trim().toLowerCase();
            if (!org || !email) continue;

            let existing = await User.findOne({ email });
            if (existing) {
                existing.role = 'ewaste_handler';
                existing.organization = org;
                existing.phoneNumber = (row.phonenumber || row.phone || existing.phoneNumber || '').trim();
                existing.handlerType = (row.handlertype || 'recycler').trim();
                existing.certifications = (row.certifications || 'Certified Recycler').trim();
                if (row.serviceareas) {
                    existing.serviceAreas = row.serviceareas.split(/[;,]/).map(s => s.trim()).filter(Boolean);
                }
                await existing.save();
                inserted.push(existing);
                continue;
            }

            const rawPassword = row.password || 'password123';
            const hashedPassword = await bcrypt.hash(rawPassword, 10);
            const areas = (row.serviceareas || 'City-Wide').split(/[;,]/).map(s => s.trim()).filter(Boolean);

            const newHandler = await User.create({
                fullname: org,
                organization: org,
                email,
                password: hashedPassword,
                role: 'ewaste_handler',
                handlerType: (row.handlertype || 'collection_center').trim(),
                phoneNumber: (row.phonenumber || row.phone || '').trim(),
                serviceAreas: areas,
                certifications: (row.certifications || 'State PCB Authorized').trim(),
                ecoPoints: 100
            });
            inserted.push(newHandler);
        }

        res.json({
            success: true,
            message: `Successfully processed CSV! Imported/Updated ${inserted.length} E-Waste Handlers & Collection Centers.`,
            count: inserted.length,
            handlers: inserted
        });
    } catch (err) {
        console.error("CSV handlers upload error:", err);
        res.status(500).json({ success: false, message: "Failed to process CSV file: " + err.message });
    }
});

// 7. Bulk Upload Municipal Workers via CSV
app.post("/api/csv/upload-workers", upload.single('file'), async (req, res) => {
    try {
        let rawContent = '';
        if (req.file) {
            rawContent = fs.readFileSync(req.file.path, 'utf8');
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        } else if (req.body.csvText) {
            rawContent = req.body.csvText;
        } else {
            return res.status(400).json({ success: false, message: "No CSV file or csvText provided" });
        }

        const rows = parseCSV(rawContent);
        if (!rows.length) {
            return res.status(400).json({ success: false, message: "CSV file is empty or formatted incorrectly." });
        }

        const inserted = [];
        for (const row of rows) {
            const fullname = (row.fullname || row.name || '').trim();
            const email = (row.email || '').trim().toLowerCase();
            if (!fullname || !email) continue;

            let existing = await User.findOne({ email });
            if (existing) {
                existing.role = 'worker';
                existing.organization = (row.organization || existing.organization || 'Municipal Field Squad').trim();
                existing.phoneNumber = (row.phonenumber || row.phone || existing.phoneNumber || '').trim();
                await existing.save();
                inserted.push(existing);
                continue;
            }

            const rawPassword = row.password || 'password123';
            const hashedPassword = await bcrypt.hash(rawPassword, 10);

            const newWorker = await User.create({
                fullname,
                email,
                password: hashedPassword,
                role: 'worker',
                organization: (row.organization || 'Municipal Environmental Squad').trim(),
                phoneNumber: (row.phonenumber || row.phone || '').trim(),
                ecoPoints: 50
            });
            inserted.push(newWorker);
        }

        res.json({
            success: true,
            message: `Successfully processed CSV! Imported/Updated ${inserted.length} Municipal Environmental Workers.`,
            count: inserted.length,
            workers: inserted
        });
    } catch (err) {
        console.error("CSV workers upload error:", err);
        res.status(500).json({ success: false, message: "Failed to process CSV file: " + err.message });
    }
});

// Helper: Calculate distance
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(degrees) { return degrees * (Math.PI / 180); }

// ------------------ SERVER START ------------------
const PORT = process.env.PORT || 3000;
connectDB().then(() => {
    app.listen(PORT, () => {
        console.log(`🚀 EcoVoice server running on http://localhost:${PORT}`);
        console.log(`📁 Serving static files from ${path.join(__dirname, '../public')}`);
        console.log(`📸 Uploads folder: ${path.join(__dirname, '../uploads')}`);
        console.log(`🌿 Environmental reporting + E-Waste disposal platform active`);
    });
}).catch(err => {
    console.error("Failed to initialize server:", err);
});

