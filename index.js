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
let paymentCollection;


const admin = require("firebase-admin");

const serviceAccount = require("./cook-sync.json");
const { Verify } = require('node:crypto');

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});


const verifyFirebaseToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Unauthorized: No token provided" });
    }
    const token = authHeader.split(" ")[1];
    try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        req.user = decodedToken;
        next();
    } catch (err) {
        console.error("Token verification failed:", err);
        res.status(401).json({ error: "Unauthorized: Invalid token" });
    }
};

async function run() {
    try {
        // await client.connect();
        const db = client.db('cooksync');
        upcomingMealsCollection = db.collection('upcomingMeals');
        usersCollection = db.collection('users');
        mealsCollection = db.collection('meals');
        upcomingMealsCollection = db.collection('upcomingMeals');
        mealRequestsCollection = db.collection('mealRequests');
        requestedMealsCollection = db.collection('mealRequests');
        reviewsCollection = db.collection('reviews');
        paymentCollection = db.collection("payment");


        app.get('/api/reviews', verifyFirebaseToken, async (req, res) => {
            const reviews = await reviewsCollection.find().toArray();
            res.send(reviews);
        });

        app.get("/api/reviews", verifyFirebaseToken, async (req, res) => {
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

        // DELETE review by ID
        app.delete('/api/reviews/:id', verifyFirebaseToken, async (req, res) => {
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

        // --- make serve to pending to delivered ---------------------------------------------------------------------------

        app.patch("/api/requestedMeals/:id/serve", verifyFirebaseToken, async (req, res) => {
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

        app.get("/api/users", verifyFirebaseToken, async (req, res) => {
            const email = req.query.email;
            if (!email) return res.status(400).json({ error: "Email is required" });

            const user = await usersCollection.findOne({ email: email.toLowerCase() });
            if (!user) return res.status(404).json({ error: "User not found" });

            res.json({ email: user.email, role: user.role });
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

        app.get("/api/meals", async (req, res) => {
            try {
                const {
                    search = "",
                    category = "All",
                    priceMin = 0,
                    priceMax = 1000000,
                    skip = 0,
                } = req.query;

                const query = {};

                // Flexible search using regex
                if (search.trim()) {
                    const keyword = search.trim();
                    query.$or = [
                        { title: { $regex: keyword, $options: "i" } },
                        { description: { $regex: keyword, $options: "i" } },
                        { category: { $regex: keyword, $options: "i" } },
                    ];
                }

                if (category !== "All") {
                    query.category = category;
                }

                query.price = {
                    $gte: parseFloat(priceMin),
                    $lte: parseFloat(priceMax),
                };

                const meals = await mealsCollection
                    .find(query)
                    .skip(parseInt(skip)) // still allows pagination, optional
                    .toArray(); // ❌ no .limit()

                res.json(meals);
            } catch (error) {
                console.error("Failed to fetch meals:", error);
                res.status(500).json({ message: "Internal Server Error" });
            }
        });

        // Example Express backend (Node.js + MongoDB)
        app.get("/api/meals", async (req, res) => {
            const sortField = req.query.sort || "createdAt"; // fallback

            let sortBy = {};
            if (sortField === "likes") sortBy = { likes: -1 };
            else if (sortField === "reviewCount") sortBy = { reviewCount: -1 };

            const meals = await Meal.find().sort(sortBy);
            res.json(meals);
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

        app.patch("/api/upcomingMeals/:id/publish", verifyFirebaseToken, async (req, res) => {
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

        app.post("/api/mealRequests", verifyFirebaseToken, async (req, res) => {
            try {
                const request = req.body;
                const result = await mealRequestsCollection.insertOne(request);
                res.send(result);
            } catch (error) {
                console.error(error);
                res.status(500).send({ message: "Server Error" });
            }
        });


        app.get("/api/mealRequests", verifyFirebaseToken, async (req, res) => {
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


        app.get('/api/requestedMeals/admin', verifyFirebaseToken, async (req, res) => {
            try {
                const search = req.query.search || "";

                // Build search filter for userEmail OR userName
                const filter = {};

                if (search) {
                    const regex = new RegExp(search, "i"); // case-insensitive

                    filter.$or = [
                        { userEmail: { $regex: regex } },
                        { userName: { $regex: regex } }
                    ];
                }

                const requestedMeals = await requestedMealsCollection
                    .find(filter)
                    .toArray();

                res.json(requestedMeals);
            } catch (error) {
                console.error("Error fetching requested meals:", error);
                res.status(500).json({ message: "Internal Server Error" });
            }
        });


        app.patch("/api/requestedMeals/:id/serve", verifyFirebaseToken, async (req, res) => {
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


        app.delete('/api/mealRequests/:id', verifyFirebaseToken, async (req, res) => {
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

        // User: Fetch Only Their Own Requested Meals
        app.get("/api/mealRequests", verifyFirebaseToken, async (req, res) => {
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

        app.delete('/api/meals/:id', verifyFirebaseToken, async (req, res) => {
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

                if (!ObjectId.isValid(mealId)) {
                    return res.status(400).json({ message: "Invalid meal ID" });
                }

                const user = await usersCollection.findOne({ email: userEmail });
                if (!user) {
                    return res.status(404).json({ message: "User not found" });
                }

                if (!["Silver", "Gold", "Platinum"].includes(user.badge)) {
                    return res.status(403).json({ message: "Only premium users can like meals" });
                }

                const meal = await upcomingMealsCollection.findOne({ _id: new ObjectId(mealId) });
                if (!meal) {
                    return res.status(404).json({ message: "Meal not found" });
                }

                if (meal.likedUsers?.includes(userEmail)) {
                    return res.status(409).json({ message: "You already liked this meal" });
                }

                const updatedResult = await upcomingMealsCollection.updateOne(
                    { _id: new ObjectId(mealId) },
                    {
                        $inc: { likes: 1 },
                        $addToSet: { likedUsers: userEmail },
                    }
                );

                const updatedMeal = await upcomingMealsCollection.findOne({ _id: new ObjectId(mealId) });

                if (updatedMeal.likes >= 10) {
                    // Publish to main meals collection
                    const { _id, ...rest } = updatedMeal;
                    const published = await mealsCollection.insertOne({ ...rest, publishedAt: new Date() });

                    // Remove from upcomingMeals
                    await upcomingMealsCollection.deleteOne({ _id: new ObjectId(mealId) });

                    return res.status(200).json({ message: "Meal liked and published!" });
                }

                res.status(200).json({ message: "Meal liked successfully" });
            } catch (error) {
                console.error("Error updating likes:", error);
                res.status(500).json({ message: "Internal server error" });
            }
        });

        ////////////////////////////////////////////////////////////////////////////////////////////////////////

        app.get('/users', verifyFirebaseToken, async (req, res) => {
            const email = req.query.email;
            const search = req.query.search || '';

            const query = {
                email: { $ne: email }
            }
            if (search) {
                const regex = new RegExp(search, 'i'); // Case-insensitive regex
                query.$or = [
                    { name: { $regex: regex } },
                    { username: { $regex: regex } },
                    { email: { $regex: regex } }
                ];
            }
            const users = await usersCollection.find(query).toArray();
            res.send(users);
        });

        app.patch('/users/admin/:id', verifyFirebaseToken, async (req, res) => {
            try {
                const userId = req.params.id;
                const result = await usersCollection.updateOne(
                    { _id: new ObjectId(userId) },
                    { $set: { role: 'admin' } }
                );

                if (result.modifiedCount === 1) {
                    res.json({ message: 'User promoted to admin' });
                } else {
                    res.status(404).json({ message: 'User not found or already admin' });
                }
            } catch (error) {
                console.error('Error promoting user:', error);
                res.status(500).json({ message: 'Failed to promote user' });
            }
        });



        ////////////////////////////////////////////////////////////////////////////////////////////////////////
        // app.get('/users/:email', async (req, res) => {
        //     const email = req.params.email;
        //     const user = await usersCollection.findOne({ email });
        //     res.send(user);
        // });

        app.get("/api/users/:email", verifyFirebaseToken, async (req, res) => {
            const user = await user.findOne({ email: req.params.email });

            if (!user) return res.status(404).json({ message: "User not found" });

            res.json({
                _id: user._id,
                email: user.email,
                badge: user.badge, // Make badge accessible at top level
                // any other fields you want
            });
        });



        app.post("/payment", async (req, res) => {
            try {
                const { email, package, badge, price, stripeToken } = req.body;

                const paymentInfo = {
                    email,
                    package,
                    badge,
                    price,
                    stripeToken,
                    date: new Date(),
                    status: "success",
                };

                const paymentResult = await paymentCollection.insertOne(paymentInfo);

                const userUpdateResult = await usersCollection.updateOne(
                    { email: email },
                    {
                        $set: {
                            badge: badge,
                            package: package,
                        },
                    }
                );
                res.status(200).send({
                    message: "Payment stored and user updated",
                    paymentId: paymentResult.insertedId,
                    userUpdated: userUpdateResult.modifiedCount > 0,
                });
            } catch (error) {
                console.error("❌ Error in /payment:", error);
                res.status(500).send({ message: "Failed to process payment" });
            }
        });


        app.get("/payments", async (req, res) => {
            try {
                const email = req.query.email;

                if (!email) {
                    return res.status(400).send({ error: "Email query param is required" });
                }

                const payments = await paymentCollection
                    .find({ email })
                    .sort({ date: -1 }) // newest first
                    .toArray();

                res.send(payments);
            } catch (error) {
                console.error("❌ Failed to fetch payments:", error);
                res.status(500).send({ error: "Failed to fetch payment history" });
            }
        });
        ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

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

        app.get('/users', verifyFirebaseToken, async (req, res) => {
            try {
                const users = await usersCollection.find().toArray();
                res.send(users);
            } catch (error) {
                console.error('GET /users error:', error);
                res.status(500).send({ message: 'Failed to fetch users' });
            }
        });

        app.get('/users/:email', verifyFirebaseToken, async (req, res) => {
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


        console.log('✅ MongoDB Connected');
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
    }
}
run();

// app.use((req, res, next) => {
//     if (!usersCollection || !mealsCollection || !upcomingMealsCollection) {
//         return res.status(503).send({ message: 'Database not initialized' });
//     }
//     next();
// });


app.get('/', (req, res) => {
    res.send('CookSync server is running!');
});

app.listen(port, () => {
    console.log(`🚀 Server running on port ${port}`);
});


// --- Review meal Routes ---------------------------------------------------------------------------

