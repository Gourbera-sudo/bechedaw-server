import { ObjectId } from "mongodb";
import "dotenv/config";
import {
  collections,
  connectDb,
  mongoClient,
  type ListingCondition,
  type ListingDoc,
} from "../db/mongo.js";

const IMG = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

const CATEGORIES = [
  {
    name: "Electronics",
    description: "Phones, laptops, cameras, audio and smart gadgets.",
    image: IMG("photo-1498049794561-7780e7231661"),
  },
  {
    name: "Furniture",
    description: "Sofas, desks, chairs and home furniture with character.",
    image: IMG("photo-1555041469-a586c61ea9bc"),
  },
  {
    name: "Vehicles",
    description: "Bicycles, motorbikes and everyday rides.",
    image: IMG("photo-1485965120184-e220f721d03e"),
  },
  {
    name: "Books",
    description: "Textbooks, novels and collectible reads.",
    image: IMG("photo-1512820790803-83ca734da794"),
  },
  {
    name: "Fashion",
    description: "Pre-loved clothing, shoes, watches and accessories.",
    image: IMG("photo-1445205170230-053b83016050"),
  },
  {
    name: "Home Appliances",
    description: "Reliable appliances for a smarter, easier home.",
    image: IMG("photo-1556911220-bff31c812dba"),
  },
];

interface SeedListing {
  title: string;
  description: string;
  price: number;
  category: string;
  condition: ListingCondition;
  location: string;
  images: string[];
  sellerEmail: string;
  status: ListingDoc["status"];
  isFeatured?: boolean;
  views: number;
  ageDays: number;
}

const LISTINGS: SeedListing[] = [
  {
    title: "iPhone 13 Pro 256GB — Sierra Blue",
    description:
      "Well cared for iPhone 13 Pro with 256GB storage. Battery health is 89%, no scratches on the screen, and it comes with the original box and a 20W charger.",
    price: 58000,
    category: "Electronics",
    condition: "like-new",
    location: "Kolkata",
    images: [IMG("photo-1511707171634-5f897ff02aa9"), IMG("photo-1592750475338-74b7b21085ab")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 486,
    ageDays: 5,
  },
  {
    title: "MacBook Air M1 13-inch (8GB/256GB)",
    description:
      "Lightweight MacBook Air with Apple M1 chip, 8GB RAM and 256GB SSD. Used for university work for two years, cycle count under 180, includes a sleeve and charger.",
    price: 56000,
    category: "Electronics",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1496181133206-80ce9b88a853"), IMG("photo-1517336714731-489689fd1ca8")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 391,
    ageDays: 12,
  },
  {
    title: "Sony WH-1000XM4 Noise Cancelling Headphones",
    description:
      "Industry-leading noise cancelling headphones in great condition. Earpads are clean, all buttons work perfectly, and the travel case is included.",
    price: 17500,
    category: "Electronics",
    condition: "like-new",
    location: "Mumbai",
    images: [IMG("photo-1505740420928-5e560c06d30e"), IMG("photo-1583394838336-acd977736f90")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 274,
    ageDays: 22,
  },
  {
    title: "Canon EOS 200D DSLR with 18-55mm Lens",
    description:
      "Entry-level DSLR that is perfect for learning photography. Shutter count around 8,000, sensor is clean, includes two batteries, charger and a 32GB memory card.",
    price: 28500,
    category: "Electronics",
    condition: "used",
    location: "Bengaluru",
    images: [IMG("photo-1516035069371-29a1b244cc32"), IMG("photo-1502920917128-1aa500764cbd")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 168,
    ageDays: 34,
  },
  {
    title: 'Samsung 43" Crystal UHD 4K Smart TV',
    description:
      "Crisp 4K smart TV with built-in streaming apps and two HDMI ports. Bought 18 months ago, moving to a new flat so selling it. Remote and stand included.",
    price: 24000,
    category: "Electronics",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1593784991095-a205069470b6"), IMG("photo-1593359677879-a4bb92f829d1")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 143,
    ageDays: 41,
  },
  {
    title: "Xiaomi Redmi Note 12 6GB/128GB",
    description:
      "Great budget phone with 6GB RAM and 128GB storage. Minor hairline scratch on the back, screen protector applied since day one, battery holds a full day easily.",
    price: 9500,
    category: "Electronics",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1598327105666-5b89351aff97")],
    sellerEmail: "seller@bechedaw.com",
    status: "pending",
    views: 12,
    ageDays: 1,
  },
  {
    title: "Urban Ladder 3-Seater Fabric Sofa",
    description:
      "Comfortable three-seater sofa in soft beige fabric with solid wood legs. Professionally cleaned last month, no stains or tears, from a pet-free home.",
    price: 22000,
    category: "Furniture",
    condition: "like-new",
    location: "Kolkata",
    images: [IMG("photo-1555041469-a586c61ea9bc"), IMG("photo-1493663284031-b7e3aefcae8e")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 358,
    ageDays: 8,
  },
  {
    title: "Solid Sheesham Study Desk",
    description:
      "Sturdy solid wood study desk with two drawers and a built-in cable slot. A few normal use marks on the top surface that polish out easily.",
    price: 8500,
    category: "Furniture",
    condition: "used",
    location: "Jaipur",
    images: [IMG("photo-1533090161767-e6ffed986c88"), IMG("photo-1518455027359-f3f8164ba6bd")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 97,
    ageDays: 48,
  },
  {
    title: "Ergonomic Mesh Office Chair",
    description:
      "Breathable mesh back office chair with adjustable height and lumbar support. Smooth wheels, no wobble, ideal for long work-from-home days.",
    price: 6500,
    category: "Furniture",
    condition: "like-new",
    location: "Kolkata",
    images: [IMG("photo-1592078615290-033ee584e267"), IMG("photo-1580480055273-228ff5388ef8")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 202,
    ageDays: 16,
  },
  {
    title: "Tall Wooden Bookshelf (5 Shelves)",
    description:
      "Spacious five-shelf wooden bookshelf in walnut finish. Assembled and ready for pickup; one small chip on the back panel that is not visible when placed against a wall.",
    price: 4500,
    category: "Furniture",
    condition: "used",
    location: "Jaipur",
    images: [IMG("photo-1507842217343-583bb7270b66")],
    sellerEmail: "seller2@bechedaw.com",
    status: "pending",
    views: 9,
    ageDays: 2,
  },
  {
    title: "Btwin Riverside 120 City Bicycle",
    description:
      "Lightweight aluminium hybrid bicycle, size M, recently serviced with new brake pads and chain. Great commuter bike for city roads and short weekend rides.",
    price: 15000,
    category: "Vehicles",
    condition: "used",
    location: "Mumbai",
    images: [IMG("photo-1485965120184-e220f721d03e"), IMG("photo-1532298229144-0ec0c57515c7")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 311,
    ageDays: 19,
  },
  {
    title: "Hero Splendor Plus (2020)",
    description:
      "Single-owner Hero Splendor Plus in matte grey. RC, insurance and PUC up to date, new tyres fitted last month, regular servicing from the authorised workshop.",
    price: 48000,
    category: "Vehicles",
    condition: "used",
    location: "Pune",
    images: [IMG("photo-1558981806-ec527fa84c39"), IMG("photo-1568772585407-9361f9bf3a87")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 229,
    ageDays: 27,
  },
  {
    title: "Kids Tricycle with Push Handle",
    description: "Bright red tricycle for toddlers aged 2-4. Some paint scuffs on the wheels, sturdy frame and comfortable seat.",
    price: 1800,
    category: "Vehicles",
    condition: "used",
    location: "Bengaluru",
    images: [IMG("photo-1571068316344-75bc76f77890")],
    sellerEmail: "seller@bechedaw.com",
    status: "rejected",
    views: 4,
    ageDays: 6,
  },
  {
    title: "Introduction to Algorithms (CLRS) 3rd Edition",
    description:
      "Classic algorithms textbook, third edition, paperback. Highlighting in the first five chapters, otherwise clean pages with no missing pages or water damage.",
    price: 1200,
    category: "Books",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1512820790803-83ca734da794")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 154,
    ageDays: 52,
  },
  {
    title: "Complete Harry Potter Hardcover Box Set",
    description:
      "All seven Harry Potter books in hardcover with the original box. Pages are crisp and unmarked; the box shows light shelf wear on one corner.",
    price: 4500,
    category: "Books",
    condition: "like-new",
    location: "Bengaluru",
    images: [IMG("photo-1544947950-fa07a98d237f"), IMG("photo-1519682337058-a94d519337bc")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 265,
    ageDays: 31,
  },
  {
    title: "Classic Leather Biker Jacket (Size L)",
    description:
      "Genuine black leather jacket with quilted shoulders and silver zippers. Tailored fit, size L, warm enough for winter mornings; worn only two seasons.",
    price: 3500,
    category: "Fashion",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1551028719-00167b16eac5"), IMG("photo-1520975954732-35dd22299614")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 188,
    ageDays: 24,
  },
  {
    title: "Nike Air Zoom Pegasus 39 — UK 9",
    description:
      "Responsive daily running shoes with less than 100km on them. Cleaned and deodorised, outsoles show minimal wear, original box included.",
    price: 4800,
    category: "Fashion",
    condition: "like-new",
    location: "Mumbai",
    images: [IMG("photo-1542291026-7eec264c27ff"), IMG("photo-1549298916-b41d501d3772")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 276,
    ageDays: 14,
  },
  {
    title: "Titan Automatic Stainless Steel Watch",
    description:
      "Reliable Titan automatic watch with a stainless steel bracelet and exhibition caseback. Keeps good time, minor desk-diving scratches on the clasp.",
    price: 9500,
    category: "Fashion",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1523275335684-37898b6baf30"), IMG("photo-1524805444758-089113d48a6d")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 172,
    ageDays: 38,
  },
  {
    title: "IFB 7kg Front Load Washing Machine",
    description:
      "7kg front-load washing machine with quick wash and delicate cycles. Works perfectly, drum was cleaned and descaled last week; includes inlet pipe.",
    price: 18000,
    category: "Home Appliances",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1626806787461-102c1bfaaea1"), IMG("photo-1582735689369-4fe89db7114c")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 119,
    ageDays: 44,
  },
  {
    title: "Voltas 1.5 Ton Inverter Split AC",
    description:
      "Energy-efficient 1.5-ton inverter split AC with cooling performance verified by a technician. Comes with remote, indoor and outdoor units; buyer arranges transport.",
    price: 26000,
    category: "Home Appliances",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1585771724684-38269d6639fd")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 214,
    ageDays: 11,
  },
  {
    title: "Apple iPad 9th Gen 64GB Wi-Fi",
    description:
      "Space Grey iPad with a 10.2-inch Retina display and 64GB storage. Includes the original 20W adapter, a tempered glass screen protector already applied and a folio case.",
    price: 19500,
    category: "Electronics",
    condition: "like-new",
    location: "Mumbai",
    images: [IMG("photo-1544244015-0df4b3ffc6b0")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 412,
    ageDays: 3,
  },
  {
    title: "iPhone 12 128GB — Black",
    description:
      "Well maintained iPhone 12 with 128GB storage and 86% battery health. Always used with a case, no cracks or dents, and Face ID works perfectly. Box and cable included.",
    price: 27500,
    category: "Electronics",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1585060544812-6b45742d762f")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 224,
    ageDays: 7,
  },
  {
    title: "JBL Flip 6 Bluetooth Speaker",
    description:
      "Portable waterproof Bluetooth speaker with punchy bass and 12-hour battery life. Used indoors only, no scratches on the body, original USB-C cable included.",
    price: 6800,
    category: "Electronics",
    condition: "like-new",
    location: "Bengaluru",
    images: [IMG("photo-1608043152269-423dbba4e7e1")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 156,
    ageDays: 14,
  },
  {
    title: "Dell Inspiron 15 Laptop (i5 11th Gen, 16GB)",
    description:
      "Reliable everyday laptop with an 11th gen Intel Core i5 processor, 16GB RAM and 512GB SSD. Battery holds around 5 hours; charger included. Great for students and office work.",
    price: 32000,
    category: "Electronics",
    condition: "used",
    location: "Pune",
    images: [IMG("photo-1588872657578-7efd1f1555ed")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 121,
    ageDays: 20,
  },
  {
    title: "Mustard Yellow Accent Armchair",
    description:
      "Stylish upholstered accent chair in mustard yellow fabric with slim black metal legs. Very comfortable for reading corners; light wear on the feet, otherwise excellent.",
    price: 7200,
    category: "Furniture",
    condition: "like-new",
    location: "Mumbai",
    images: [IMG("photo-1586023492125-27b2c045efd7")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 298,
    ageDays: 6,
  },
  {
    title: "Solid Wood Bar Stool",
    description:
      "Sturdy counter-height bar stool with a contoured wooden seat and footrest. Minimal assembly needed, all screws and Allen key included. Fits kitchen counters and balconies.",
    price: 3200,
    category: "Furniture",
    condition: "like-new",
    location: "Bengaluru",
    images: [IMG("photo-1503602642458-232111445657")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 141,
    ageDays: 13,
  },
  {
    title: "Queen Size Upholstered Bed with Storage",
    description:
      "Tufted queen-size bed with hydraulic under-bed storage and a padded headboard in beige linen fabric. Minor scuff on one side panel, mattress not included. Pickup from Jaipur.",
    price: 16500,
    category: "Furniture",
    condition: "used",
    location: "Jaipur",
    images: [IMG("photo-1505693416388-ac5ce068fe85")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 109,
    ageDays: 26,
  },
  {
    title: "City Road Bicycle (Single Speed)",
    description:
      "Lightweight single-speed road bicycle with a clean white frame, comfortable saddle and new brake cables. Ideal for daily commutes and flat city rides. Serviced last week.",
    price: 11000,
    category: "Vehicles",
    condition: "like-new",
    location: "Bengaluru",
    images: [IMG("photo-1571068316344-75bc76f77890")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 178,
    ageDays: 9,
  },
  {
    title: "Bajaj Pulsar NS200 (2019)",
    description:
      "Single-owner naked street bike in orange and black, 24,000 km on the odometer. RC, insurance and PUC valid; new tyres and a fresh service done last month.",
    price: 62000,
    category: "Vehicles",
    condition: "used",
    location: "Pune",
    images: [IMG("photo-1558981403-c5f9899a28bc")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 164,
    ageDays: 23,
  },
  {
    title: "The Design of Everyday Things — Paperback",
    description:
      "Don Norman's classic on human-centred design, paperback edition. Clean pages with a few pencil notes in the margins of the first two chapters.",
    price: 450,
    category: "Books",
    condition: "like-new",
    location: "Kolkata",
    images: [IMG("photo-1495446815901-a7297e633e8d")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 88,
    ageDays: 17,
  },
  {
    title: "JEE Advanced Study Pack (FIITJEE + NCERT)",
    description:
      "Bundle of FIITJEE Advanced material for Physics, Chemistry and Maths along with NCERT textbooks. Some highlighting and solved examples marked; no missing pages.",
    price: 2200,
    category: "Books",
    condition: "used",
    location: "Jaipur",
    images: [IMG("photo-1497633762265-9d179a990aa6")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 76,
    ageDays: 29,
  },
  {
    title: "Paulo Coelho Collection — 5 Book Bundle",
    description:
      "Five Paulo Coelho paperbacks including The Alchemist and The Pilgrimage. Well read with slightly tanned page edges, covers intact and no torn pages.",
    price: 1100,
    category: "Books",
    condition: "used",
    location: "Mumbai",
    images: [IMG("photo-1543002588-bfa74002ed7e")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 95,
    ageDays: 33,
  },
  {
    title: "Quilted Leather Sling Bag",
    description:
      "Elegant black quilted sling bag with a gold-tone chain strap and zip top. Fits a phone, wallet and small essentials; used only a handful of times.",
    price: 4200,
    category: "Fashion",
    condition: "like-new",
    location: "Mumbai",
    images: [IMG("photo-1548036328-c9fa89d128fa")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 241,
    ageDays: 9,
  },
  {
    title: "Navy Laptop Backpack (25L)",
    description:
      "Durable navy backpack with a padded 15-inch laptop sleeve, three zip compartments and side bottle pocket. Zippers run smoothly; light wear on the base.",
    price: 1200,
    category: "Fashion",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1553062407-98eeb64c6a62")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 84,
    ageDays: 18,
  },
  {
    title: "Ray-Ban Round Metal Sunglasses",
    description:
      "Classic round metal-frame sunglasses with green tinted lenses and full UV protection. Lenses are scratch-free; includes a protective case and cleaning cloth.",
    price: 5800,
    category: "Fashion",
    condition: "like-new",
    location: "Bengaluru",
    images: [IMG("photo-1511499767150-a48a237f0083"), IMG("photo-1572635196237-14b3f281503f")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 149,
    ageDays: 12,
  },
  {
    title: "Cotton Kurta & Dupatta Set (Size M)",
    description:
      "Handloom cotton kurta with matching dupatta in a soft neutral palette, size M. Worn once for a family function and professionally laundered since.",
    price: 1900,
    category: "Fashion",
    condition: "like-new",
    location: "Jaipur",
    images: [IMG("photo-1445205170230-053b83016050")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 103,
    ageDays: 21,
  },
  {
    title: "Smart Robot Vacuum Cleaner",
    description:
      "Self-charging robot vacuum with app scheduling and multi-surface cleaning modes. Works perfectly on tiles, wood and low-pile carpets; replacement brushes and dock included.",
    price: 12500,
    category: "Home Appliances",
    condition: "like-new",
    location: "Pune",
    images: [IMG("photo-1558317374-067fb5f30001")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    isFeatured: true,
    views: 187,
    ageDays: 7,
  },
  {
    title: "Bajaj 750W Mixer Grinder",
    description:
      "Powerful 750W mixer grinder with three stainless steel jars for grinding masalas, chutneys and smoothies. Motor runs smoothly; jars show light use.",
    price: 1800,
    category: "Home Appliances",
    condition: "used",
    location: "Kolkata",
    images: [IMG("photo-1585515320310-259814833e62")],
    sellerEmail: "seller@bechedaw.com",
    status: "approved",
    views: 72,
    ageDays: 25,
  },
  {
    title: "Retro 190L Single-Door Refrigerator",
    description:
      "Charming mint-green retro-style 190L refrigerator with direct cool technology. Cooling is strong, door seal is tight, and it has been cleaned and defrosted before listing.",
    price: 9500,
    category: "Home Appliances",
    condition: "used",
    location: "Pune",
    images: [IMG("photo-1571175443880-49e1d25b2bc5")],
    sellerEmail: "seller2@bechedaw.com",
    status: "approved",
    views: 126,
    ageDays: 30,
  },
  {
    title: "Samsung Galaxy Tab S6 Lite (Wi-Fi, 64GB)",
    description:
      "10.4-inch Android tablet with S Pen, 64GB storage and a clear protective case. Screen is clean with a pre-applied protector; battery lasts a full day of classes.",
    price: 16500,
    category: "Electronics",
    condition: "like-new",
    location: "Kolkata",
    images: [IMG("photo-1498049794561-7780e7231661")],
    sellerEmail: "seller@bechedaw.com",
    status: "pending",
    views: 7,
    ageDays: 1,
  },
  {
    title: "Grey Cotton Baseball Cap",
    description:
      "Washed grey cotton cap with an adjustable strap at the back. Lightly worn and freshly cleaned, no fading or fraying; one size fits most adults.",
    price: 650,
    category: "Fashion",
    condition: "used",
    location: "Mumbai",
    images: [IMG("photo-1521369909029-2afed882baee")],
    sellerEmail: "seller2@bechedaw.com",
    status: "pending",
    views: 5,
    ageDays: 2,
  },
];

async function upsertUserByEmail(
  email: string,
  update: Record<string, unknown>,
): Promise<Record<string, any>> {
  const user = await collections.users().findOneAndUpdate(
    { email },
    {
      $set: { ...update, updatedAt: new Date() },
      $setOnInsert: { createdAt: new Date() },
    },
    { returnDocument: "after" },
  );
  if (!user) {
    throw new Error(
      `Seed user ${email} not found. Run "npm run seed:auth" in bechedaw-client first.`,
    );
  }
  return user;
}

async function main() {
  await connectDb();
  console.log("Connected to MongoDB database:", process.env.MONGODB_DB ?? "bechedaw");

  const admin = await upsertUserByEmail("admin@bechedaw.com", {
    name: "Bechedaw Admin",
    role: "admin",
    sellerStatus: "approved",
    isBanned: false,
    isSuspended: false,
    phone: "9876500001",
    address: "Bechedaw HQ, College Street, Kolkata 700073",
  });

  const buyer = await upsertUserByEmail("buyer@bechedaw.com", {
    name: "Ananya Sharma",
    role: "user",
    isBanned: false,
    isSuspended: false,
    phone: "9876500002",
    address: "Flat 12B, Lake Gardens, Kolkata 700045",
  });
  await collections.users().updateOne({ _id: buyer._id }, { $unset: { sellerStatus: "" } });

  const seller = await upsertUserByEmail("seller@bechedaw.com", {
    name: "Rohan Mehta",
    role: "seller",
    sellerStatus: "approved",
    isBanned: false,
    isSuspended: false,
    businessName: "Kolkata Gadget Hub",
    businessDescription:
      "Curated pre-owned electronics and rides from Kolkata, tested and described honestly.",
    phone: "9876500003",
    address: "Shop 14, New Market, Kolkata 700087",
  });

  const seller2 = await upsertUserByEmail("seller2@bechedaw.com", {
    name: "Meera Iyer",
    role: "seller",
    sellerStatus: "approved",
    isBanned: false,
    isSuspended: false,
    businessName: "Rangoli Home & Living",
    businessDescription:
      "Handpicked furniture, fashion and home essentials for warm, lived-in Indian homes.",
    phone: "9876500004",
    address: "Shop 7, Linking Road, Mumbai 400050",
  });

  const pending = await upsertUserByEmail("pending@bechedaw.com", {
    name: "Arjun Deshpande",
    role: "seller",
    sellerStatus: "pending",
    isBanned: false,
    isSuspended: false,
    businessName: "Bengaluru Cycle Corner",
    businessDescription: "Restored bicycles and commuter accessories from Bengaluru.",
    phone: "9876500005",
    address: "MG Road, Bengaluru 560001",
  });

  // Categories
  const categoryMap = new Map<string, ObjectId>();
  for (const category of CATEGORIES) {
    const doc = await collections.categories().findOneAndUpdate(
      { name: category.name },
      {
        $set: { description: category.description, image: category.image, isActive: true },
        $setOnInsert: { _id: new ObjectId(), name: category.name, createdAt: new Date() },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (doc) categoryMap.set(category.name, doc._id);
  }
  console.log(`Seeded ${categoryMap.size} categories`);

  // Listings
  const sellerByEmail: Record<string, ObjectId> = {
    "seller@bechedaw.com": seller._id,
    "seller2@bechedaw.com": seller2._id,
    "pending@bechedaw.com": pending._id,
  };
  const listingMap = new Map<string, ListingDoc>();
  for (const item of LISTINGS) {
    const sellerId = sellerByEmail[item.sellerEmail];
    const categoryId = categoryMap.get(item.category);
    if (!sellerId || !categoryId) continue;
    const createdAt = daysAgo(item.ageDays);
    const $set: Record<string, unknown> = {
      description: item.description,
      images: item.images,
      price: item.price,
      categoryId,
      condition: item.condition,
      location: item.location,
      sellerId,
      status: item.status,
      isFeatured: Boolean(item.isFeatured),
      views: item.views,
      updatedAt: createdAt,
    };
    const doc = await collections.listings().findOneAndUpdate(
      { title: item.title, sellerId },
      {
        $set,
        $setOnInsert: { _id: new ObjectId(), title: item.title, createdAt },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (doc) listingMap.set(item.title, doc as ListingDoc);
  }
  console.log(`Seeded ${listingMap.size} listings`);

  // Listings with active paid orders stay marked as sold instead of reverting to their seed status.
  const activeOrders = await collections
    .orders()
    .find({ status: { $in: ["confirmed", "shipped", "delivered"] }, paymentStatus: "paid" })
    .toArray();
  for (const order of activeOrders) {
    await collections.listings().updateOne(
      { _id: order.listingId, status: { $ne: "sold" } },
      { $set: { status: "sold", updatedAt: new Date() } },
    );
  }

  // Buyer wishlist
  const wishlistTitles = [
    "iPhone 13 Pro 256GB — Sierra Blue",
    "Urban Ladder 3-Seater Fabric Sofa",
    "Nike Air Zoom Pegasus 39 — UK 9",
  ];
  await collections.users().updateOne(
    { _id: buyer._id },
    {
      $set: {
        wishlist: wishlistTitles
          .map((t) => listingMap.get(t)?._id)
          .filter((id): id is ObjectId => Boolean(id)),
      },
    },
  );

  // Seller applications
  const existingApp = await collections.sellerApplications().findOne({ userId: pending._id });
  if (!existingApp) {
    await collections.sellerApplications().insertOne({
      _id: new ObjectId(),
      userId: pending._id,
      businessName: "Bengaluru Cycle Corner",
      businessDescription:
        "I restore and sell commuter bicycles in Bengaluru. Every bike is serviced before listing and I share honest condition notes.",
      nidOrDocument: "https://placehold.co/600x400/png?text=Aadhaar+PAN+Document",
      status: "pending",
      reviewedBy: null,
      reviewedAt: null,
      createdAt: daysAgo(2),
    });
  }
  for (const sellerDoc of [seller, seller2]) {
    const existing = await collections.sellerApplications().findOne({ userId: sellerDoc._id });
    if (!existing) {
      await collections.sellerApplications().insertOne({
        _id: new ObjectId(),
        userId: sellerDoc._id,
        businessName: sellerDoc.businessName ?? "Bechedaw Seller",
        businessDescription: sellerDoc.businessDescription ?? "",
        nidOrDocument: "https://placehold.co/600x400/png?text=Verified+Document",
        status: "approved",
        reviewedBy: admin._id,
        reviewedAt: daysAgo(30),
        createdAt: daysAgo(35),
      });
    }
  }

  // Seeded orders, payments and reviews
  const seedOrders = [
    {
      key: "seed-order-sony",
      buyerEmail: "buyer@bechedaw.com",
      listingTitle: "Sony WH-1000XM4 Noise Cancelling Headphones",
      status: "delivered" as const,
      ageDays: 18,
      review: {
        rating: 5,
        comment:
          "Excellent sound and noise cancelling. The headphones arrived exactly as described and Meera packed them really well!",
      },
    },
    {
      key: "seed-order-harry-potter",
      buyerEmail: "buyer@bechedaw.com",
      listingTitle: "Complete Harry Potter Hardcover Box Set",
      status: "delivered" as const,
      ageDays: 10,
      review: {
        rating: 4,
        comment:
          "Books are in great condition. One dust jacket had a tiny crease, but the seller mentioned it upfront.",
      },
    },
    {
      key: "seed-order-macbook",
      buyerEmail: "buyer@bechedaw.com",
      listingTitle: "MacBook Air M1 13-inch (8GB/256GB)",
      status: "shipped" as const,
      ageDays: 4,
      review: null,
    },
    {
      key: "seed-order-washing-machine",
      buyerEmail: "buyer@bechedaw.com",
      listingTitle: "IFB 7kg Front Load Washing Machine",
      status: "confirmed" as const,
      ageDays: 1,
      review: null,
    },
  ];

  let seededOrderCount = 0;
  for (const seed of seedOrders) {
    const listing = listingMap.get(seed.listingTitle);
    const buyerDoc = seed.buyerEmail === "buyer@bechedaw.com" ? buyer : null;
    if (!listing || !buyerDoc) continue;

    let order = await collections.orders().findOne({
      buyerId: buyerDoc._id,
      listingId: listing._id,
    });
    const createdAt = daysAgo(seed.ageDays);
    if (!order) {
      const orderId = new ObjectId();
      const sellerDoc = await collections.users().findOne({ _id: listing.sellerId });
      order = {
        _id: orderId,
        buyerId: buyerDoc._id,
        sellerId: listing.sellerId,
        listingId: listing._id,
        amount: listing.price,
        status: seed.status,
        paymentStatus: "paid",
        shippingAddress: buyerDoc.address ?? "Flat 12B, Lake Gardens, Kolkata 700045",
        listingTitle: listing.title,
        listingImage: listing.images[0],
        buyerName: buyerDoc.name,
        sellerName: sellerDoc?.businessName ?? sellerDoc?.name,
        createdAt,
        updatedAt: daysAgo(Math.max(0, seed.ageDays - 2)),
      };
      await collections.orders().insertOne(order);

      const transactionId = `BCH-SEED-${seed.key.toUpperCase()}`;
      await collections.payments().updateOne(
        { transactionId },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            orderId,
            transactionId,
            amount: listing.price,
            method: "sandbox",
            status: "paid",
            gatewayResponse: { provider: "sandbox", seeded: true },
            createdAt,
          },
        },
        { upsert: true },
      );
      seededOrderCount += 1;
    }

    await collections.listings().updateOne(
      { _id: listing._id },
      { $set: { status: "sold", updatedAt: createdAt } },
    );

    if (seed.review && order) {
      await collections.reviews().updateOne(
        { orderId: order._id },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            orderId: order._id,
            reviewerId: buyerDoc._id,
            sellerId: listing.sellerId,
            listingId: listing._id,
            rating: seed.review.rating,
            comment: seed.review.comment,
            createdAt: daysAgo(Math.max(0, seed.ageDays - 3)),
          },
        },
        { upsert: true },
      );
    }
  }
  console.log(`Seeded ${seededOrderCount} new orders with payments and reviews`);

  // Welcome notifications (idempotent by user + title)
  const notifications = [
    {
      userId: buyer._id,
      title: "Welcome to Bechedaw",
      message: "Browse verified listings, save favourites to your wishlist and buy with confidence.",
      type: "welcome",
      link: "/listings",
    },
    {
      userId: seller._id,
      title: "Your seller account is approved",
      message: "Your store Kolkata Gadget Hub is live. Create a listing to reach buyers across India.",
      type: "seller-approved",
      link: "/dashboard/seller/listings/create",
    },
    {
      userId: seller2._id,
      title: "Your seller account is approved",
      message: "Rangoli Home & Living is live on Bechedaw. Keep your listings fresh and respond quickly to orders.",
      type: "seller-approved",
      link: "/dashboard/seller",
    },
    {
      userId: pending._id,
      title: "Seller application received",
      message: "Your application for Bengaluru Cycle Corner is pending admin review. We will notify you soon.",
      type: "seller-pending",
      link: "/dashboard/seller",
    },
  ];
  for (const n of notifications) {
    const exists = await collections
      .notifications()
      .findOne({ userId: n.userId, title: n.title });
    if (!exists) {
      await collections.notifications().insertOne({
        _id: new ObjectId(),
        ...n,
        read: false,
        createdAt: daysAgo(3),
      });
    }
  }

  console.log("Seed complete.");
  const adminPassword = process.env.ADMIN_PASSWORD || "Admin@123";
  console.log(`Test accounts: admin@bechedaw.com / ${adminPassword}, buyer@bechedaw.com / Buyer@123, seller@bechedaw.com / Seller@123, seller2@bechedaw.com / Seller@1234, pending@bechedaw.com / Pending@123`);
  await mongoClient.close();
}

main().catch(async (error) => {
  console.error(error);
  await mongoClient.close().catch(() => undefined);
  process.exit(1);
});
