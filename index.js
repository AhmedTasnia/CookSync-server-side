const express = require('express');
const cors = require('cors');
require('dotenv').config();
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const { MongoClient, ServerApiVersion } = require('mongodb');
const { ObjectId } = require('mongodb');

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.z4rbelh.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    },
});

let usersCollection;
let mealsCollection;
let upcomingMealsCollection;
let mealRequestsCollection;
let requestedMealsCollection;

async function run() {
    try {
        await client.connect();
        const db = client.db('cooksync');
        upcomingMealsCollection = db.collection('upcomingMeals');
        usersCollection = db.collection('users');
        mealsCollection = db.collection('meals');
        upcomingMealsCollection = db.collection('upcomingMeals');
        mealRequestsCollection = db.collection('mealRequests');
        requestedMealsCollection = db.collection('mealRequests');
        reviewsCollection = db.collection('reviews');



        console.log('✅ MongoDB Connected');
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
    }
}
run();

app.use((req, res, next) => {
    if (!usersCollection || !mealsCollection || !upcomingMealsCollection) {
        return res.status(503).send({ message: 'Database not initialized' });
    }
    next();
});



// --- Review meal Routes ---------------------------------------------------------------------------



app.get('/api/reviews', async (req, res) => {
    const reviews = await reviewsCollection.find().toArray();
    res.send(reviews);
});


// app.get("/api/user-reviews", async (req, res) => {
//     try {
//         const userEmail = req.query.email;

//         if (!userEmail) {
//             return res.status(400).json({ error: "Email query parameter is required" });
//         }

//         const pipeline = [
//             {
//                 $match: { userEmail: userEmail }, // 🔍 Only reviews by this user
//             },
//             {
//                 $lookup: {
//                     from: "meals",
//                     localField: "mealId",
//                     foreignField: "_id",
//                     as: "mealData",
//                 },
//             },
//             { $unwind: "$mealData" },
//             {
//                 $lookup: {
//                     from: "reviews",
//                     localField: "mealId",
//                     foreignField: "mealId",
//                     as: "allReviewsForMeal",
//                 },
//             },
//             {
//                 $addFields: {
//                     likes: "$mealData.likes", // 👍 Get like count from meal
//                     reviews_count: { $size: "$allReviewsForMeal" }, // 🧮 Count all reviews for that meal
//                 },
//             },
//             {
//                 $project: {
//                     _id: 1,
//                     mealId: 1,
//                     mealTitle: 1,
//                     review: 1,
//                     createdAt: 1,
//                     likes: 1,
//                     reviews_count: 1,
//                 },
//             },
//         ];

//         const userReviewsWithCounts = await reviewsCollection.aggregate(pipeline).toArray();
//         res.json(userReviewsWithCounts);
//     } catch (error) {
//         console.error("Error fetching user-specific reviews:", error);
//         res.status(500).json({ error: "Failed to fetch user reviews" });
//     }
// });


app.get("/api/reviews", async (req, res) => {
  try {
    const pipeline = [
      {
        $lookup: {
          from: "meals",
          localField: "mealId",
          foreignField: "_id",
          as: "mealData",
        },
      },
      { $unwind: "$mealData" },
      {
        $lookup: {
          from: "reviews",
          localField: "mealId",
          foreignField: "mealId",
          as: "allReviewsForMeal",
        },
      },
      {
        $addFields: {
          likes: "$mealData.likes",
          reviews_count: { $size: "$allReviewsForMeal" },
        },
      },
      {
        $project: {
          userEmail: 1,
          userName: 1,
          mealId: 1,
          mealTitle: 1,
          review: 1,
          createdAt: 1,
          likes: 1,
          reviews_count: 1,
        },
      },
    ];

    const reviewsWithCounts = await reviewsCollection.aggregate(pipeline).toArray();
    res.json(reviewsWithCounts);
  } catch (error) {
    console.error("Error fetching reviews:", error);
    res.status(500).json({ error: "Failed to fetch reviews" });
  }
});


// POST a new review
app.post('/api/reviews', async (req, res) => {
    try {
        const {
            userEmail,
            userName,
            mealId,
            mealTitle,
            distributorName,
            review,
            createdAt,
        } = req.body;

        if (!userEmail || !userName || !mealId || !review) {
            return res.status(400).json({ message: 'Missing required fields' });
        }

        const reviewDoc = {
            userEmail,
            userName,
            mealId: new ObjectId(mealId),
            mealTitle,
            distributorName,
            review,
            createdAt: createdAt ? new Date(createdAt) : new Date(),
        };

        const result = await reviewsCollection.insertOne(reviewDoc);

        if (result.insertedId) {
            res.status(201).json({
                _id: result.insertedId,
                ...reviewDoc,
            });
        } else {
            res.status(500).json({ message: 'Failed to save review' });
        }
    } catch (error) {
        console.error('Error posting review:', error);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET reviews by mealId
app.get('/api/reviews/:mealId', async (req, res) => {
    try {
        const { mealId } = req.params;
        if (!ObjectId.isValid(mealId)) {
            return res.status(400).json({ message: 'Invalid meal ID' });
        }

        const reviews = await reviewsCollection
            .find({ mealId: new ObjectId(mealId) })
            .sort({ createdAt: -1 })
            .toArray();

        res.json(reviews);
    } catch (error) {
        console.error('Error fetching reviews by mealId:', error);
        res.status(500).json({ message: 'Server error' });
    }
});

// /api/reviews/user/:email

// GET reviews by userEmail
// app.get('/api/reviews/user/:email', async (req, res) => {
//   const userEmail = req.params.email;
//   try {
//     const userReviews = await reviewsCollection
//       .find({ userEmail })
//       .sort({ createdAt: -1 })
//       .toArray();
//     res.json(userReviews);
//   } catch (error) {
//     console.error('Error fetching user reviews:', error);
//     res.status(500).json({ message: 'Failed to fetch reviews' });
//   }
// });

// DELETE review by ID
app.delete('/api/reviews/:id', async (req, res) => {
    const reviewId = req.params.id;
    try {
        const result = await reviewsCollection.deleteOne({
            _id: new ObjectId(reviewId),
        });
        if (result.deletedCount === 0) {
            return res.status(404).json({ message: 'Review not found' });
        }
        res.json({ message: 'Review deleted' });
    } catch (error) {
        console.error('Error deleting review:', error);
        res.status(500).json({ message: 'Failed to delete review' });
    }
});

app.patch('/api/reviews/:id', async (req, res) => {
    const { id } = req.params;
    const { review } = req.body;

    if (!ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid review ID" });
    }

    try {
        const result = await reviewsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { review } }
        );

        if (result.modifiedCount > 0) {
            res.json({ message: "Review updated" });
        } else {
            res.status(404).json({ message: "Review not found or unchanged" });
        }
    } catch (error) {
        console.error("Error updating review:", error);
        res.status(500).json({ message: "Failed to update review" });
    }
});




///////////////////////////////////////////////////////

app.post('/api/reviews', async (req, res) => {
    try {
        const { mealId, userId, reviewText, likes = 0 } = req.body;

        if (!mealId || !reviewText) {
            return res.status(400).json({ error: 'mealId and reviewText are required' });
        }

        const newReview = {
            mealId: new ObjectId(mealId),
            userId: userId ? new ObjectId(userId) : null,
            review: reviewText,
            likes,
            createdAt: new Date(),
        };

        const insertResult = await reviewsCollection.insertOne(newReview);
        if (!insertResult.acknowledged) {
            return res.status(500).json({ error: 'Failed to add review' });
        }

        // Increment review count for the meal
        await mealsCollection.updateOne(
            { _id: new ObjectId(mealId) },
            { $inc: { reviews_count: 1 } }
        );

        res.status(201).json({ message: 'Review added and meal review count incremented' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Start your server as usual (adjust port)
app.listen(3000, () => {
    console.log('Server listening on port 3000');
});



// --- make serve to pending to delivered ---------------------------------------------------------------------------
app.get("/api/requestedMeals/admin", async (req, res) => {
    const search = req.query.search || "";
    const query = {
        $or: [
            { userEmail: { $regex: search, $options: "i" } },
            { userName: { $regex: search, $options: "i" } },
        ],
    };
    const meals = await requestedMealsCollection.find(query).toArray();
    res.json(meals);
});

// ✅ PATCH - Serve Requested Meal (Change status to Delivered)
app.patch("/api/requestedMeals/:id/serve", async (req, res) => {
    try {
        const id = req.params.id;
        const filter = { _id: new ObjectId(id) };
        const updateDoc = {
            $set: { status: "Delivered" },
        };
        const result = await requestedMealsCollection.updateOne(filter, updateDoc);
        if (result.modifiedCount === 0) {
            return res.status(404).json({ error: "Meal not found or already served." });
        }
        res.json({ message: "Meal marked as Delivered." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to update meal status." });
    }
});


//////////////////////////////////////////////////// Updating meals

app.put('/api/meals/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const { title, distributorName, rating, price } = req.body;

        const updateFields = {};
        if (title !== undefined) updateFields.title = title;
        if (distributorName !== undefined) updateFields.distributorName = distributorName;
        if (rating !== undefined) updateFields.rating = rating;
        if (price !== undefined) updateFields.price = price;

        const result = await mealsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: updateFields }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'Meal not found' });
        }

        const updatedMeal = await mealsCollection.findOne({ _id: new ObjectId(id) });
        res.json(updatedMeal);
    } catch (error) {
        console.error('Failed to update meal:', error);
        res.status(500).json({ error: 'Failed to update meal' });
    }
});



////////////////////////////////////////////////////Fetching user make admin
// GET /users?search=...
app.get('/users', async (req, res) => {
    try {
        const search = req.query.search || '';
        const regex = new RegExp(search, 'i');

        const users = await usersCollection
            .find({ $or: [{ username: regex }, { email: regex }] })
            .project({ username: 1, email: 1, role: 1, subscription: 1 }) // Select only needed fields
            .toArray();

        res.json(users);
    } catch (err) {
        console.error('Error fetching users:', err);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

// PATCH /users/admin/:id
app.patch('/users/admin/:id', async (req, res) => {
    try {
        const userId = req.params.id;
        const filter = { _id: new ObjectId(userId) };
        const updateDoc = { $set: { role: 'admin' } };

        const result = await usersCollection.updateOne(filter, updateDoc);

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ message: 'User promoted to admin' });
    } catch (err) {
        console.error('Error updating user role:', err);
        res.status(500).json({ error: 'Failed to update user role' });
    }
});

app.patch('/api/meals/:id', async (req, res) => {
    try {
        const mealId = req.params.id;
        const updateData = req.body;

        // Optionally: Validate updateData fields here

        // Remove any fields that should not be updated (like _id)
        delete updateData._id;

        const result = await mealsCollection.updateOne(
            { _id: new ObjectId(mealId) },
            { $set: updateData }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: "Meal not found" });
        }

        // Return the updated meal document
        const updatedMeal = await mealsCollection.findOne({ _id: new ObjectId(mealId) });
        res.json(updatedMeal);
    } catch (error) {
        console.error('Error updating meal:', error);
        res.status(500).json({ error: "Failed to update meal" });
    }
});

//////////////////////////////////////////////////////////////////////////////////////////////

app.get("/api/users", async (req, res) => {
    const email = req.query.email;
    if (!email) return res.status(400).json({ error: "Email is required" });

    // Lookup user from database
    const user = await usersCollection.findOne({ email: email.toLowerCase() });
    if (!user) return res.status(404).json({ error: "User not found" });

    // Return only necessary fields (including role)
    res.json({ email: user.email, role: user.role });
});

// --- Payment Routes ---------------------------------------------------------------------------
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

// --- Meal Routes -------------------------------------------------------------------------------------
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



app.get('/api/meals', async (req, res) => {
    try {
        const sortField = req.query.sort || null;
        let sortObj = {};

        if (sortField === 'likes') {
            sortObj = { likes: -1 };
        } else if (sortField === 'reviews_count') {
            sortObj = { reviews_count: -1 };
        }

        // Aggregation pipeline to join meals with review counts
        const pipeline = [
            {
                $lookup: {
                    from: 'reviews',
                    localField: '_id',
                    foreignField: 'mealId',
                    as: 'reviews',
                },
            },
            {
                $addFields: {
                    reviews_count: { $size: '$reviews' },
                },
            },
            {
                $project: {
                    reviews: 0, // exclude full review array
                },
            },
        ];

        if (sortField) {
            pipeline.push({ $sort: sortObj });
        }

        const meals = await mealsCollection.aggregate(pipeline).toArray();
        res.json(meals);
    } catch (error) {
        console.error('Failed to fetch meals:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/meals/:id', async (req, res) => {
    try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
            return res.status(400).send({ message: "Invalid meal ID format" });
        }

        const meal = await mealsCollection.findOne({ _id: new ObjectId(id) });

        if (!meal) {
            return res.status(404).send({ message: "Meal not found" });
        }

        if (meal.ingredients && typeof meal.ingredients === "string") {
            meal.ingredients = meal.ingredients.split(",").map(item => item.trim());
        }

        res.send(meal);
    } catch (error) {
        console.error('GET /api/meals/:id error:', error);
        res.status(500).send({ message: 'Failed to fetch meal' });
    }
});

// -------------Upcoming Meals Routes -------------------------------------------------------------
app.post("/api/upcomingMeals", async (req, res) => {
    try {
        const meal = req.body;
        const result = await upcomingMealsCollection.insertOne(meal);
        res.send(result);
    } catch (error) {
        console.error(error);
        res.status(500).send({ error: "Failed to add meal" });
    }
});

app.get('/api/upcomingMeals', async (req, res) => {
    try {
        const meals = await upcomingMealsCollection.find().toArray();
        res.json(meals);
    } catch (error) {
        res.status(500).json({ message: 'Failed to fetch upcoming meals' });
    }
});

app.get('/api/meals/upcoming', async (req, res) => {
    try {
        const upcomingMeals = await mealsCollection.find({ date: { $gte: new Date() } }).toArray();
        res.send(upcomingMeals);
    } catch (error) {
        console.error('GET /api/meals/upcoming error:', error);
        res.status(500).send({ message: 'Failed to fetch upcoming meals' });
    }
});


// --- Publish upcoming meal to meals collection ---

app.patch("/api/upcomingMeals/:id/publish", async (req, res) => {
    try {
        const id = req.params.id;
        const upcomingMeal = await upcomingMealsCollection.findOne({ _id: new ObjectId(id) });
        if (!upcomingMeal) return res.status(404).send({ error: "Meal not found" });

        // Add post time
        upcomingMeal.postTime = new Date();

        const result = await mealsCollection.insertOne(upcomingMeal);
        await upcomingMealsCollection.deleteOne({ _id: new ObjectId(id) });

        res.send(result);
    } catch (error) {
        console.error("Publish meal error:", error);
        res.status(500).send({ error: "Failed to publish meal" });
    }
});



// --------------------------------------------------------------------------------------------------------

// --------------------------------------------------------------------------

app.post("/api/mealRequests", async (req, res) => {
    try {
        const { userName, userEmail, mealId, mealTitle, distributorName, status, requestTime } = req.body;

        const newRequest = {
            userName,
            userEmail,
            mealId,
            mealTitle,
            distributorName,
            status,
            requestTime,
        };

        const result = await mealRequestsCollection.insertOne(newRequest); // Example MongoDB collection
        res.send(result);
    } catch (error) {
        console.error("Failed to save meal request:", error);
        res.status(500).send({ error: "Failed to save meal request" });
    }
});

app.post("/api/mealRequests", async (req, res) => {
    try {
        const request = req.body;
        const result = await mealRequestsCollection.insertOne(request);
        res.send(result);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server Error" });
    }
});

// GET: /api/mealRequests
// app.get("/api/mealRequests", async (req, res) => {
//     const requests = await mealRequestsCollection.find().toArray();
//     res.send(requests);
// });



app.get("/api/mealRequests", async (req, res) => {
    try {
        const userEmail = req.query.userEmail;
        const query = userEmail ? { userEmail } : {};
        const result = await mealRequestsCollection.find(query).toArray();
        res.send(result);
    } catch (error) {
        console.error(error);
        res.status(500).send('Failed to fetch meal requests');
    }
});
// -------------------------------------------------------------------------------------
// PATCH /api/meals/:id/like
app.patch("/api/meals/:id/like", async (req, res) => {
    try {
        const mealId = req.params.id;
        const { userEmail } = req.body;

        const result = await mealsCollection.updateOne(
            { _id: new ObjectId(mealId) },
            { $inc: { likes: 1 } }
        );

        if (result.modifiedCount === 1) {
            res.send({ message: "Liked successfully" });
        } else {
            res.status(404).send({ message: "Meal not found" });
        }
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to like the meal" });
    }
});
///////////////////////////////////////////////////////////////////////////////////////////////////////


///////////////////////////////////////////////////////////////////////////////////////////////////////
// Admin side requested meals getting

app.get('/api/requestedMeals/admin', async (req, res) => {
    try {
        const mealRequests = await mealRequestsCollection.aggregate([
            {
                $addFields: {
                    mealIdObj: { $toObjectId: "$mealId" }
                }
            },
            {
                $lookup: {
                    from: 'meals',
                    localField: 'mealIdObj',
                    foreignField: '_id',
                    as: 'mealDetails',
                }
            },
            { $unwind: '$mealDetails' },
            {
                $project: {
                    _id: 1,
                    userEmail: 1,
                    userName: 1,
                    status: 1,
                    requestTime: 1,
                    mealId: 1,
                    'mealDetails.title': 1,
                    'mealDetails.likes': 1,
                    'mealDetails.reviews_count': 1,
                    'mealDetails.image': 1,
                }
            }
        ]).toArray();

        res.json(mealRequests);
    } catch (error) {
        console.error('Failed to fetch meal requests:', error);
        res.status(500).json({ error: 'Failed to fetch meal requests' });
    }
});


app.patch("/api/requestedMeals/:id/serve", async (req, res) => {
    try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid ID format" });
        }

        const result = await requestedMealsCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { status: "Delivered" } }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ message: "Requested meal not found" });
        }

        res.json({ message: "Status updated to Delivered" });
    } catch (error) {
        console.error("PATCH /api/requestedMeals/:id/serve error:", error);
        res.status(500).json({ message: "Failed to update status" });
    }
});

app.post("/api/mealRequests", async (req, res) => {
    try {
        const request = req.body;
        const result = await mealRequestsCollection.insertOne(request);
        res.send(result);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server Error" });
    }
});

// ///////////////////////////////////////////////////////////////////////////////////////////////////////


app.delete('/api/mealRequests/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const query = { _id: new ObjectId(id) };
        const result = await mealRequestsCollection.deleteOne(query);
        if (result.deletedCount > 0) {
            res.send({ success: true, message: 'Meal request deleted.' });
        } else {
            res.status(404).send({ success: false, message: 'Meal request not found.' });
        }
    } catch (error) {
        console.error('Delete error:', error);
        res.status(500).send({ success: false, error: 'Failed to delete meal request' });
    }
});

// app.get("/api/mealRequests", async (req, res) => {
//   try {
//     const userEmail = req.query.userEmail;
//     console.log("Fetching meal requests for email:", userEmail);  // Debug log

//     if (!userEmail) {
//       return res.status(400).json({ error: "userEmail query parameter is required" });
//     }

//     const requests = await MealRequest.find({ userEmail: userEmail }).lean();
//     console.log("Requests found:", requests.length);  // Debug log

//     res.json(requests);
//   } catch (error) {
//     console.error("Error fetching meal requests:", error);
//     res.status(500).json({ error: "Server error fetching meal requests" });
//   }
// });

// Assuming you are using Express.js and MongoDB
// User: Fetch Only Their Own Requested Meals
app.get("/api/mealRequests", async (req, res) => {
    try {
        const userEmail = req.query.userEmail;
        const query = userEmail ? { userEmail } : {};
        const result = await mealRequests.find(query).toArray();
        res.send(result);
    } catch (error) {
        console.error(error);
        res.status(500).send('Failed to fetch meal requests');
    }
});

///////////////////////////////////////////////////////////////////////////////////////////////////////////

app.delete('/api/meals/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const query = { _id: new ObjectId(id) };
        const result = await mealsCollection.deleteOne(query);
        if (result.deletedCount > 0) {
            res.send({ success: true, message: 'Meal deleted successfully.' });
        } else {
            res.status(404).send({ success: false, message: 'Meal not found.' });
        }
    } catch (error) {
        console.error('Delete error:', error);
        res.status(500).send({ success: false, error: 'Failed to delete meal' });
    }
});

//////////////////////////////////////////////////////////////////////
app.patch("/api/upcomingMeals/:id/like", async (req, res) => {
    try {
        const mealId = req.params.id;
        const { userEmail } = req.body;

        if (!userEmail) {
            return res.status(400).json({ message: "User email is required." });
        }

        // 1. Fetch user to get membership badge
        const user = await usersCollection.findOne({ email: userEmail });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        const premiumBadges = ["Silver", "Gold", "Platinum"];
        if (!premiumBadges.includes(user.badge)) {
            return res.status(403).json({
                message: "Only premium members (Silver, Gold, Platinum) can like meals.",
            });
        }

        // 2. Fetch meal
        const meal = await upcomingMealsCollection.findOne({ _id: new ObjectId(mealId) });
        if (!meal) {
            return res.status(404).json({ message: "Meal not found." });
        }

        // 3. Check if user already liked
        if (meal.likedBy && meal.likedBy.includes(userEmail)) {
            return res.status(400).json({ message: "You already liked this meal." });
        }

        // 4. Update likes and likedBy
        await upcomingMealsCollection.updateOne(
            { _id: new ObjectId(mealId) },
            {
                $inc: { likes: 1 },
                $addToSet: { likedBy: userEmail },
            }
        );

        res.status(200).json({ message: "Liked successfully." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Internal server error." });
    }
});


////////////////////////////////////////////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////////////////////////////////////////////
app.get('/users/:email', async (req, res) => {
    const email = req.params.email;
    const user = await usersCollection.findOne({ email });
    res.send(user);
});



app.post('/payments', async (req, res) => {
    const { email, package, badge, price, transactionId } = req.body;

    const paymentResult = await paymentsCollection.insertOne(req.body);

    // ✅ Update user's membership to Silver / Gold / Platinum
    await usersCollection.updateOne(
        { email },
        { $set: { membership: badge } }
    );

    res.send(paymentResult);
});
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

// app.get('/api/mealRequests', async (req, res) => {
//   const userEmail = req.query.userEmail;

//   if (!userEmail) {
//     return res.status(400).json({ error: 'Missing userEmail query parameter' });
//   }

//   try {
//     const mealRequests = await mealRequestsCollection.aggregate([
//       { $match: { userEmail: userEmail } },
//       {
//         $lookup: {
//           from: 'meals',            // collection name of meals
//           localField: 'mealId',     // field in mealRequests
//           foreignField: '_id',      // field in meals
//           as: 'mealDetails',
//         }
//       },
//       { $unwind: '$mealDetails' }, // to convert array to object
//       {
//         $project: {
//           _id: 1,
//           userEmail: 1,
//           status: 1,
//           requestTime: 1,
//           // Include meal fields you want:
//           'mealId': 1,
//           'mealDetails.title': 1,
//           'mealDetails.likes': 1,
//           'mealDetails.reviews_count': 1,
//           'mealDetails.image': 1, // optional for UI
//         }
//       }
//     ]).toArray();

//     res.json(mealRequests);
//   } catch (error) {
//     console.error('Failed to fetch meal requests:', error);
//     res.status(500).json({ error: 'Failed to fetch meal requests' });
//   }
// });


// -----------------------------------------------------------------------------------------

// --- Users Routes ---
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
