const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const { MongoClient, ServerApiVersion } = require('mongodb');

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.z4rbelh.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

let usersCollection;

// Connect to MongoDB and initialize usersCollection
async function run() {
  try {
    await client.connect();
    const db = client.db('cooksync'); // Use your DB name exactly as in your cluster
    usersCollection = db.collection('users');
    console.log('✅ MongoDB Connected');
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
  }
}
run();

// Middleware to ensure usersCollection is ready
app.use((req, res, next) => {
  if (!usersCollection) {
    return res.status(503).send({ message: 'Database not initialized' });
  }
  next();
});

// Create new user with default badge "bronze"
app.post('/users', async (req, res) => {
  try {
    const user = req.body;

    if (!user.badge) {
      user.badge = "bronze";  // default badge
    }

    const existingUser = await usersCollection.findOne({ email: user.email });
    if (existingUser) {
      return res.status(409).send({ message: "User already exists." });
    }

    const result = await usersCollection.insertOne(user);
    res.send(result);
  } catch (error) {
    console.error('POST /users error:', error);
    res.status(500).send({ message: "Internal Server Error" });
  }
});

// Get all users
app.get('/users', async (req, res) => {
  try {
    const users = await usersCollection.find().toArray();
    res.send(users);
  } catch (error) {
    console.error('GET /users error:', error);
    res.status(500).send({ message: 'Failed to fetch users' });
  }
});

// Get user by email (used by frontend)
app.get('/users/:email', async (req, res) => {
  try {
    const email = req.params.email;
    const user = await usersCollection.findOne({ email });

    if (!user) {
      return res.status(404).send({ message: 'User not found' });
    }

    res.send(user);
  } catch (error) {
    console.error('GET /users/:email error:', error);
    res.status(500).send({ message: 'Internal Server Error' });
  }
});

app.get('/', (req, res) => {
  res.send('CookSync server is running!');
});

app.listen(port, () => {
  console.log(`🚀 Server running on port ${port}`);
});
