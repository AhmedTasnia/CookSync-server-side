const express = require('express');
const cors = require('cors');
require('dotenv').config();
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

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
let mealsCollection; // ✅ added

async function run() {
  try {
    await client.connect();
    const db = client.db('cooksync');
    usersCollection = db.collection('users');
    mealsCollection = db.collection('meals'); // ✅ added
    console.log('✅ MongoDB Connected');
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
  }
}
run();

app.use((req, res, next) => {
  if (!usersCollection) {
    return res.status(503).send({ message: 'Database not initialized' });
  }
  next();
});

// --- Payment Related Routes START --- 
app.post("/create-payment-intent", async (req, res) => {
  try {
    const { price } = req.body;
    const paymentIntent = await stripe.paymentIntents.create({
      amount: price,
      currency: "usd",
      payment_method_types: ["card"],
    });
    res.send({ clientSecret: paymentIntent.client_secret });
  } catch (error) {
    console.error("POST /create-payment-intent error:", error);
    res.status(500).send({ message: "Failed to create payment intent" });
  }
});

// app.post("/payments", async (req, res) => {
//   try {
//     const { email, package, badge, price, transactionId } = req.body;

//     const updateDoc = {
//       $set: {
//         badge,
//         lastPurchase: {
//           package,
//           price,
//           transactionId,
//           date: new Date(),
//         },
//       },
//     };

//     const result = await usersCollection.updateOne(
//       { email },
//       updateDoc,
//       { upsert: true }
//     );

//     res.send({ message: "Payment saved & badge updated", result });
//   } catch (error) {
//     console.error("POST /payments error:", error);
//     res.status(500).send({ message: "Failed to save payment" });
//   }
// });

app.get("/payments", async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) {
      return res.status(400).send({ message: "Missing user email" });
    }

    const user = await usersCollection.findOne({ email });
    if (!user || !user.lastPurchase) {
      return res.send([]);
    }

    const paymentHistory = [
      {
        _id: user._id,
        mealTitle: user.lastPurchase.package,
        price: user.lastPurchase.price,
        transactionId: user.lastPurchase.transactionId,
        date: user.lastPurchase.date,
      },
    ];

    res.send(paymentHistory);
  } catch (error) {
    console.error("GET /payments error:", error);
    res.status(500).send({ message: "Failed to fetch payment history" });
  }
});
// --- Payment Related Routes END ---


// ✅ --- Meal Related Route START ---
app.post("/api/meals", async (req, res) => {
  try {
    const mealData = req.body;
    const result = await mealsCollection.insertOne(mealData);
    res.send({ message: "Meal added successfully!", result });
  } catch (error) {
    console.error("POST /api/meals error:", error);
    res.status(500).send({ message: "Failed to add meal" });
  }
});

app.get("/api/meals", async (req, res) => {
  try {
    const meals = await mealsCollection.find().toArray();
    res.send(meals);
  } catch (error) {
    console.error("GET /api/meals error:", error);
    res.status(500).send({ message: "Failed to fetch meals" });
  }
});


app.get('/api/meals', async (req, res) => {
  try {
    const sortField = req.query.sort;
    let sortOption = {};

    if (sortField === "likes" || sortField === "reviews_count") {
      // Descending sort by the requested field
      sortOption[sortField] = -1;
    }

    const meals = await mealsCollection.find({})
      .sort(sortOption)
      .toArray();

    res.json(meals);
  } catch (error) {
    console.error("Failed to fetch meals:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.get('/api/meals', async (req, res) => {
  const { search = "", category = "All", priceMin = 0, priceMax = 100, skip = 0, limit = 9 } = req.query;
  const query = {
    title: { $regex: search, $options: "i" },
    category: category !== "All" ? category : { $exists: true },
    price: { $gte: Number(priceMin), $lte: Number(priceMax) },
  };
  const meals = await mealsCollection
    .find(query)
    .skip(Number(skip))
    .limit(Number(limit))
    .toArray();
  res.send(meals);
});

app.get("/api/meals", async (req, res) => {
  try {
    const {
      search = "",
      category = "All",
      priceMin = 0,
      priceMax = 100,
      skip = 0,
      limit = 9,
    } = req.query;

    const query = {
      title: { $regex: search, $options: "i" },
      price: { $gte: Number(priceMin), $lte: Number(priceMax) },
    };

    if (category !== "All") {
      query.category = category;
    }

    const meals = await mealsCollection
      .find(query)
      .skip(Number(skip))
      .limit(Number(limit))
      .toArray();

    res.send(meals);
  } catch (error) {
    console.error("Failed to fetch meals:", error);
    res.status(500).send({ error: "Failed to fetch meals" });
  }
});



// ✅ --- Meal Related Route END ---


// Existing User Routes (Unchanged)
app.post('/users', async (req, res) => {
  try {
    const user = req.body;
    if (!user.badge) user.badge = "bronze";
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

app.get('/users', async (req, res) => {
  try {
    const users = await usersCollection.find().toArray();
    res.send(users);
  } catch (error) {
    console.error('GET /users error:', error);
    res.status(500).send({ message: 'Failed to fetch users' });
  }
});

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
