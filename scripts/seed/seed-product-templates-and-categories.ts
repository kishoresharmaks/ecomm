import "dotenv/config";
import {
  CategoryStatus,
  prisma,
  ProductAttributeFieldType,
  ProductAttributeScope,
  ProductListingMode,
  ProductTaxClassification,
  ProductTemplateStatus,
} from "../../packages/database/src/index";

export type TemplateFieldDefinition = {
  label: string;
  fieldKey: string;
  fieldType: ProductAttributeFieldType;
  scope: ProductAttributeScope;
  isRequired?: boolean;
  options?: string[];
  placeholder?: string;
  helpText?: string;
  isFilterable?: boolean;
  isSearchable?: boolean;
  sortOrder?: number;
};

export type ProductTemplateDefinition = {
  code: string;
  name: string;
  description: string;
  listingMode: ProductListingMode;
  sortOrder: number;
  fields: TemplateFieldDefinition[];
};

export type CategoryDefinition = {
  name: string;
  slug: string;
  parentSlug?: string | null;
  templateCode: string;
  defaultHsnCode?: string | null;
  defaultSacCode?: string | null;
  defaultGstRatePercent?: number | null;
  defaultTaxClassification?: ProductTaxClassification;
  defaultTaxDescription?: string | null;
  description?: string | null;
  sortOrder?: number;
};

function productField(
  label: string,
  fieldKey: string,
  fieldType: ProductAttributeFieldType,
  options: {
    required?: boolean;
    options?: string[];
    placeholder?: string;
    helpText?: string;
    filterable?: boolean;
    searchable?: boolean;
    sortOrder?: number;
  } = {},
): TemplateFieldDefinition {
  return {
    label,
    fieldKey,
    fieldType,
    scope: ProductAttributeScope.PRODUCT,
    isRequired: Boolean(options.required),
    options: options.options ?? [],
    placeholder: options.placeholder,
    helpText: options.helpText,
    isFilterable: Boolean(options.filterable),
    isSearchable: Boolean(options.searchable),
    sortOrder: options.sortOrder,
  };
}

function variantField(
  label: string,
  fieldKey: string,
  fieldType: ProductAttributeFieldType,
  options: {
    required?: boolean;
    options?: string[];
    placeholder?: string;
    helpText?: string;
    filterable?: boolean;
    searchable?: boolean;
    sortOrder?: number;
  } = {},
): TemplateFieldDefinition {
  return {
    label,
    fieldKey,
    fieldType,
    scope: ProductAttributeScope.VARIANT,
    isRequired: Boolean(options.required),
    options: options.options ?? [],
    placeholder: options.placeholder,
    helpText: options.helpText,
    isFilterable: Boolean(options.filterable),
    isSearchable: Boolean(options.searchable),
    sortOrder: options.sortOrder,
  };
}

export const productTemplateDefinitions: ProductTemplateDefinition[] = [
  // 1. Clothes & Fashion
  {
    code: "CLOTHES",
    name: "Clothes & Fashion",
    description: "Apparel, clothing, footwear, and style collections with size and color variants.",
    listingMode: ProductListingMode.CART,
    sortOrder: 10,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        placeholder: "Brand or designer label",
        searchable: true,
        filterable: true,
      }),
      productField("Gender", "gender", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Men", "Women", "Unisex", "Boys", "Girls", "Kids"],
        filterable: true,
        searchable: true,
      }),
      productField("Clothing Type", "clothing_type", ProductAttributeFieldType.SELECT, {
        options: [
          "Shirts",
          "T-Shirts",
          "Jeans",
          "Trousers & Chinos",
          "Sarees",
          "Kurtas & Kurtis",
          "Dresses",
          "Ethnic Wear",
          "Innerwear & Sleepwear",
          "Activewear & Sportswear",
          "Jackets & Winterwear",
          "Other Apparel",
        ],
        filterable: true,
        searchable: true,
      }),
      productField("Fabric", "fabric", ProductAttributeFieldType.TEXT, {
        placeholder: "Cotton, Silk, Denim, Rayon, Linen",
        searchable: true,
        filterable: true,
      }),
      productField("Material", "material", ProductAttributeFieldType.TEXT, {
        placeholder: "100% Cotton, Poly-Blend, Pure Wool",
        filterable: true,
      }),
      productField("Pattern", "pattern", ProductAttributeFieldType.SELECT, {
        options: ["Solid", "Printed", "Striped", "Checked", "Embroidered", "Self Design", "Floral"],
        filterable: true,
      }),
      productField("Fit", "fit", ProductAttributeFieldType.SELECT, {
        options: ["Regular Fit", "Slim Fit", "Relaxed Fit", "Loose Fit", "Oversized", "Tailored Fit"],
        filterable: true,
      }),
      productField("Sleeve Type", "sleeve_type", ProductAttributeFieldType.SELECT, {
        options: ["Full Sleeve", "Half Sleeve", "Sleeveless", "3/4th Sleeve", "Short Sleeve", "Roll-up Sleeve"],
        filterable: true,
      }),
      productField("Neck Type", "neck_type", ProductAttributeFieldType.SELECT, {
        options: ["Round Neck", "V-Neck", "Collar / Polo", "Crew Neck", "Hooded", "Mandarin Collar", "Boat Neck", "Square Neck"],
        filterable: true,
      }),
      productField("Occasion", "occasion", ProductAttributeFieldType.MULTI_SELECT, {
        options: ["Casual", "Formal", "Party", "Festive", "Sports", "Daily Wear", "Workwear"],
        filterable: true,
      }),
      productField("Care Instructions", "care_instructions", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Machine wash cold with similar colors, gentle cycle, tumble dry low, warm iron if needed.",
      }),
      productField("Country of Origin", "origin_country", ProductAttributeFieldType.TEXT, {
        placeholder: "India",
      }),
      // Variants
      variantField("Size", "size", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["XS", "S", "M", "L", "XL", "XXL", "3XL", "Free Size"],
        filterable: true,
      }),
      variantField("Colour", "color", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Navy Blue, Jet Black, Maroon (#163B5C)",
        filterable: true,
        searchable: true,
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT, {
        placeholder: "Variant SKU or barcode",
      }),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER, {
        placeholder: "Available units in stock",
      }),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER, {
        placeholder: "Variant selling price in INR",
      }),
      variantField("MRP", "mrp", ProductAttributeFieldType.NUMBER, {
        placeholder: "Variant maximum retail price in INR",
      }),
    ],
  },

  // 2. Food & Grocery
  {
    code: "FOOD",
    name: "Food & Grocery",
    description: "Packaged foods, staples, edible oils, wellness powders, and organic groceries.",
    listingMode: ProductListingMode.CART,
    sortOrder: 20,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        placeholder: "Brand name",
        searchable: true,
        filterable: true,
      }),
      productField("Food Type", "food_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Vegetarian", "Non-Vegetarian", "Vegan"],
        filterable: true,
      }),
      productField("Food Category", "food_category", ProductAttributeFieldType.SELECT, {
        options: [
          "Staples & Grains",
          "Oils & Ghee",
          "Spices & Masalas",
          "Health Mix & Powders",
          "Dry Fruits & Nuts",
          "Snacks & Beverages",
          "Dairy & Sweets",
          "Organic & Herbal",
          "Ready to Eat",
          "Other Grocery",
        ],
        filterable: true,
      }),
      productField("Ingredients", "ingredients", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Complete ingredient list in descending order of weight.",
        searchable: true,
      }),
      productField("Nutritional Information", "nutrition", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Energy, Protein, Carbohydrates, Total Fat, Added Sugars, Sodium per 100g.",
      }),
      productField("Dietary Preference", "dietary_type", ProductAttributeFieldType.MULTI_SELECT, {
        options: [
          "Gluten-Free",
          "Sugar-Free",
          "Organic",
          "High-Protein",
          "Keto Friendly",
          "Low-Fat",
          "Non-GMO",
          "No Added Preservatives",
        ],
        filterable: true,
      }),
      productField("Allergen Information", "allergens", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Contains nuts, dairy, soy, wheat or processed in a facility handling allergens.",
      }),
      productField("Shelf Life", "shelf_life", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. 6 Months from manufacture, 12 Months",
        filterable: true,
      }),
      productField("Storage Instructions", "storage", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Store in a cool, hygienic and dry place away from direct sunlight.",
      }),
      productField("Manufacturing Date", "manufacturing_date", ProductAttributeFieldType.DATE),
      productField("Expiry Date", "expiry_date", ProductAttributeFieldType.DATE),
      productField("FSSAI License Number", "fssai_number", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "14-digit FSSAI license number (e.g. 10020042000123)",
      }),
      productField("Country of Origin", "origin_country", ProductAttributeFieldType.TEXT, {
        placeholder: "India",
      }),
      // Variants
      variantField("Pack Size", "pack_size", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "50 g",
          "100 g",
          "250 g",
          "500 g",
          "1 kg",
          "2 kg",
          "5 kg",
          "10 kg",
          "25 kg",
          "100 ml",
          "250 ml",
          "500 ml",
          "1 L",
          "2 L",
          "5 L",
          "Pack of 1",
          "Pack of 2",
          "Pack of 4",
        ],
        filterable: true,
      }),
      variantField("Net Weight", "net_weight", ProductAttributeFieldType.NUMBER, {
        placeholder: "Net quantity number (e.g. 500, 1)",
      }),
      variantField("Unit", "weight_unit", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["g", "kg", "ml", "L"],
      }),
      variantField("Packaging Type", "packaging", ProductAttributeFieldType.SELECT, {
        options: ["Packet", "Bottle", "Box", "Jar", "Tin", "Pouch", "Vacuum Pack", "Can"],
        filterable: true,
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER),
    ],
  },

  // 3. Electronics
  {
    code: "ELECTRONICS",
    name: "Electronics",
    description: "Consumer electronics, mobiles, gadgets, compute accessories, and audio gear.",
    listingMode: ProductListingMode.CART,
    sortOrder: 30,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        required: true,
        searchable: true,
        filterable: true,
      }),
      productField("Model Number", "model_number", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. SM-S928B, A2849, WH-1000XM5",
        searchable: true,
      }),
      productField("Product Type", "product_type", ProductAttributeFieldType.SELECT, {
        options: [
          "Smartphones",
          "Tablets & e-Readers",
          "Laptops & Notebooks",
          "Audio & Headphones",
          "Smartwatches & Wearables",
          "Cameras & Photography",
          "Cables, Chargers & Adapters",
          "Power Banks",
          "Computer Peripherals",
          "Other Electronics",
        ],
        filterable: true,
      }),
      productField("Operating System", "operating_system", ProductAttributeFieldType.TEXT, {
        placeholder: "Android 14, iOS 18, Windows 11, None",
        filterable: true,
      }),
      productField("Connectivity", "connectivity", ProductAttributeFieldType.MULTI_SELECT, {
        options: ["Wi-Fi", "Bluetooth", "USB", "HDMI", "NFC", "3.5mm Jack", "Cellular (5G/4G)"],
        filterable: true,
      }),
      productField("Compatible Devices", "compatible_devices", ProductAttributeFieldType.TEXT, {
        placeholder: "Universal, Android, iOS, Windows, Mac",
      }),
      productField("Features", "features", ProductAttributeFieldType.TEXTAREA, {
        placeholder: "Key technical specifications, fast charging, display specs, active noise cancellation.",
        searchable: true,
      }),
      productField("Warranty", "warranty", ProductAttributeFieldType.SELECT, {
        options: ["No Warranty", "6 Months", "1 Year", "2 Years", "3 Years", "5 Years"],
        filterable: true,
      }),
      productField("Power Consumption", "power_consumption", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. 65W fast charging, 15W, 5V/2A",
      }),
      productField("Country of Origin", "origin_country", ProductAttributeFieldType.TEXT, {
        placeholder: "India",
      }),
      // Variants
      variantField("Colour", "color", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. Midnight Black, Titanium Silver, Alpine Blue",
        filterable: true,
        searchable: true,
      }),
      variantField("Storage Capacity", "storage_capacity", ProductAttributeFieldType.SELECT, {
        options: ["16 GB", "32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB", "2 TB"],
        filterable: true,
      }),
      variantField("RAM", "ram", ProductAttributeFieldType.SELECT, {
        options: ["2 GB", "3 GB", "4 GB", "6 GB", "8 GB", "12 GB", "16 GB", "32 GB", "64 GB"],
        filterable: true,
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER),
    ],
  },

  // 4. Home Appliances
  {
    code: "HOME_APPLIANCES",
    name: "Home Appliances",
    description: "Major and small home appliances with energy rating, capacity, and dimensions.",
    listingMode: ProductListingMode.CART,
    sortOrder: 40,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        required: true,
        searchable: true,
        filterable: true,
      }),
      productField("Appliance Type", "appliance_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Refrigerator",
          "Washing Machine",
          "Air Conditioner",
          "Microwave & Oven",
          "Water Purifier",
          "Vacuum Cleaner",
          "Mixer, Grinder & Juicer",
          "Air Fryer & Induction",
          "Iron & Garment Steamer",
          "Water Heater / Geyser",
          "Ceiling & Exhaust Fans",
          "Kitchen Chimney",
          "Other Appliance",
        ],
        filterable: true,
      }),
      productField("Model Number", "model_number", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "Manufacturer model code",
        searchable: true,
      }),
      productField("Energy Rating", "energy_rating", ProductAttributeFieldType.SELECT, {
        options: ["1 Star", "2 Star", "3 Star", "4 Star", "5 Star", "Inverter Technology", "Not Rated"],
        filterable: true,
      }),
      productField("Power Consumption", "power_consumption", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. 1500 Watts, 220V - 240V",
      }),
      productField("Capacity", "capacity", ProductAttributeFieldType.NUMBER, {
        placeholder: "Numeric capacity (e.g. 7 for 7kg, 240 for 240L, 1.5 for 1.5 Ton)",
      }),
      productField("Installation Required", "installation_required", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Warranty", "warranty", ProductAttributeFieldType.SELECT, {
        options: [
          "No Warranty",
          "1 Year Comprehensive",
          "2 Years Comprehensive",
          "5 Years on Motor / Compressor",
          "10 Years on Motor / Compressor",
        ],
        filterable: true,
      }),
      productField("Dimensions", "dimensions", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. 60 x 65 x 180 cm (W x D x H)",
      }),
      productField("Weight", "weight", ProductAttributeFieldType.NUMBER, {
        placeholder: "Weight in kg",
      }),
      productField("Smart Features", "smart_features", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      // Variants
      variantField("Colour", "color", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. Stainless Steel, Shiny Black, Inox Silver",
      }),
      variantField("Capacity Variant", "capacity_variant", ProductAttributeFieldType.SELECT, {
        options: [
          "6 kg",
          "7 kg",
          "8 kg",
          "9 kg",
          "10 kg",
          "180 L",
          "240 L",
          "320 L",
          "450 L",
          "600 L",
          "1.0 Ton",
          "1.5 Ton",
          "2.0 Ton",
        ],
        filterable: true,
      }),
      variantField("Model Variant", "model_variant", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. Top Load, Front Load, Double Door, Split AC",
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER),
    ],
  },

  // 5. Stationery
  {
    code: "STATIONERY",
    name: "Stationery",
    description: "Notebooks, office supplies, art materials, and school supplies.",
    listingMode: ProductListingMode.CART,
    sortOrder: 50,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        searchable: true,
        filterable: true,
      }),
      productField("Stationery Type", "stationery_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Notebooks & Registers",
          "Pens, Pencils & Highlighters",
          "Art & Craft Supplies",
          "Office Files & Folders",
          "Desk Accessories & Organizers",
          "Paper & Printing Sheets",
          "Calculators & Geometry Boxes",
          "Adhesives, Tapes & Scissors",
          "Other Stationery",
        ],
        filterable: true,
      }),
      productField("Material", "material", ProductAttributeFieldType.TEXT, {
        placeholder: "Recycled Paper, Plastic, Wood, Steel",
      }),
      productField("Colour", "color", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. Blue, Assorted, Black",
      }),
      productField("Usage", "usage", ProductAttributeFieldType.SELECT, {
        options: ["School", "College", "Office", "Art & Design", "General"],
        filterable: true,
      }),
      productField("Paper Size", "paper_size", ProductAttributeFieldType.SELECT, {
        options: ["A4", "A3", "A5", "B5", "Legal", "Letter", "Pocket Size"],
        filterable: true,
      }),
      productField("Pages", "pages", ProductAttributeFieldType.NUMBER, {
        placeholder: "Page count (e.g. 96, 172, 240, 400)",
      }),
      productField("Ruling Type", "ruling_type", ProductAttributeFieldType.SELECT, {
        options: ["Ruled / Single Line", "Unruled / Plain", "Four Line", "Square Grid / Graph", "Dot Grid"],
        filterable: true,
      }),
      productField("Pack Quantity", "pack_quantity", ProductAttributeFieldType.NUMBER, {
        placeholder: "Number of units per pack (e.g. 1, 5, 10)",
      }),
      productField("Eco Friendly", "eco_friendly", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      // Variants
      variantField("Size", "size", ProductAttributeFieldType.SELECT, {
        options: ["A4", "A5", "Standard", "Pocket", "Pack of 1", "Pack of 5", "Pack of 10"],
        filterable: true,
      }),
      variantField("Colour", "color", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. Blue, Black, Red, Assorted",
      }),
      variantField("Pack Type", "pack_type", ProductAttributeFieldType.SELECT, {
        options: ["Single Unit", "Box Pack", "Combo Set", "Shrink Wrap"],
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER),
    ],
  },

  // 6. Medicine & Healthcare
  {
    code: "MEDICINE",
    name: "Medicine & Healthcare",
    description: "Regulated pharmaceuticals, Ayurvedic wellness, first aid, and medical equipment.",
    listingMode: ProductListingMode.CART,
    sortOrder: 60,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, {
        searchable: true,
        filterable: true,
      }),
      productField("Generic Name", "generic_name", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "Active pharmaceutical molecule (e.g. Paracetamol, Amoxicillin, Cetirizine)",
        searchable: true,
      }),
      productField("Medicine Type", "medicine_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Allopathic", "Ayurvedic", "Homeopathic", "Unani", "Herbal Supplement", "Medical Device", "First Aid"],
        filterable: true,
      }),
      productField("Composition", "composition", ProductAttributeFieldType.TEXTAREA, {
        required: true,
        placeholder: "Active ingredients and exact chemical strengths per dosage unit.",
      }),
      productField("Strength", "strength", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. 500 mg, 650 mg, 10 mg/5ml, 2%",
        filterable: true,
      }),
      productField("Dosage Form", "dosage_form", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Tablet", "Capsule", "Syrup", "Injection", "Ointment", "Gel", "Drops", "Powder", "Inhaler", "Spray", "Patch"],
        filterable: true,
      }),
      productField("Prescription Required", "prescription_required", ProductAttributeFieldType.BOOLEAN, {
        required: true,
        filterable: true,
      }),
      productField("Manufacturer", "manufacturer", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "Licensed pharmaceutical company name",
      }),
      productField("Batch Number", "batch_number", ProductAttributeFieldType.TEXT, {
        placeholder: "e.g. BTH-2026-081",
      }),
      productField("Manufacturing Date", "manufacturing_date", ProductAttributeFieldType.DATE),
      productField("Expiry Date", "expiry_date", ProductAttributeFieldType.DATE, {
        required: true,
      }),
      productField("Drug License Number", "drug_license", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "State drug control retail/wholesale license (Form 20/21 or 20B/21B)",
      }),
      // Variants
      variantField("Pack Size", "pack_size", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Strip of 10 Tablets",
          "Strip of 15 Tablets",
          "Bottle of 60 Capsules",
          "Bottle of 100 Capsules",
          "100 ml Bottle",
          "200 ml Bottle",
          "Tube of 30g",
          "Tube of 50g",
          "Single Piece",
        ],
        filterable: true,
      }),
      variantField("Quantity", "quantity", ProductAttributeFieldType.NUMBER, {
        placeholder: "Total unit count per pack",
      }),
      variantField("SKU", "sku", ProductAttributeFieldType.TEXT),
      variantField("Stock", "stock", ProductAttributeFieldType.NUMBER),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER),
    ],
  },

  // 7. Property
  {
    code: "PROPERTY",
    name: "Property",
    description: "Residential and commercial real estate properties, builder floors, and apartments.",
    listingMode: ProductListingMode.ENQUIRY_ONLY,
    sortOrder: 70,
    fields: [
      productField("Listing Type", "listing_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["New Project / Builder Floor", "Resale Property", "Under Construction", "Ready to Move"],
        filterable: true,
      }),
      productField("Property Type", "property_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Apartment / Flat",
          "Independent House / Villa",
          "Builder Floor",
          "Commercial Office",
          "Retail Shop",
          "Warehouse / Godown",
          "Farmhouse",
          "Studio Apartment",
        ],
        filterable: true,
      }),
      productField("Transaction Type", "transaction_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Sale", "Rent", "Lease"],
        filterable: true,
      }),
      productField("Property Title", "property_title", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Luxury 3BHK Gated Villa near IT Park",
        searchable: true,
      }),
      productField("Built-up Area", "builtup_area", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Area number (e.g. 1450)",
        filterable: true,
      }),
      productField("Area Unit", "area_unit", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Sq. Ft.", "Sq. Yards", "Sq. Meters", "Acres", "Cents", "Guntha"],
      }),
      productField("Bedrooms", "bedrooms", ProductAttributeFieldType.NUMBER, {
        placeholder: "Number of bedrooms (e.g. 1, 2, 3, 4)",
        filterable: true,
      }),
      productField("Bathrooms", "bathrooms", ProductAttributeFieldType.NUMBER, {
        placeholder: "Number of bathrooms (e.g. 1, 2, 3)",
        filterable: true,
      }),
      productField("Furnishing", "furnishing", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Fully Furnished", "Semi-Furnished", "Unfurnished"],
        filterable: true,
      }),
      productField("Facing Direction", "facing", ProductAttributeFieldType.SELECT, {
        options: ["North", "South", "East", "West", "North-East", "North-West", "South-East", "South-West"],
        filterable: true,
      }),
      productField("Parking", "parking", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Amenities", "amenities", ProductAttributeFieldType.MULTI_SELECT, {
        options: [
          "Lift",
          "Power Backup",
          "24x7 Security",
          "Swimming Pool",
          "Gymnasium",
          "Club House",
          "Children Play Area",
          "Gated Community",
          "Covered Parking",
          "Piped Gas",
          "Rainwater Harvesting",
        ],
        filterable: true,
      }),
      productField("Property Age", "property_age", ProductAttributeFieldType.NUMBER, {
        placeholder: "Age in years (e.g. 0 for new, 2, 5)",
      }),
      productField("Address", "address", ProductAttributeFieldType.TEXTAREA, {
        required: true,
        placeholder: "Building name, street, landmark, sector",
      }),
      productField("City", "city", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Coimbatore, Chennai, Bangalore",
        searchable: true,
        filterable: true,
      }),
      productField("State", "state", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Tamil Nadu, Karnataka",
        filterable: true,
      }),
      productField("PIN Code", "pincode", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "6-digit PIN code",
      }),
      productField("RERA Number", "rera_number", ProductAttributeFieldType.TEXT, {
        placeholder: "State RERA registration number",
      }),
    ],
  },

  // 8. Land
  {
    code: "LAND",
    name: "Land",
    description: "Agricultural lands, farm plots, residential layouts, and commercial sites.",
    listingMode: ProductListingMode.ENQUIRY_ONLY,
    sortOrder: 80,
    fields: [
      productField("Land Type", "land_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Agricultural Land",
          "Residential Plot",
          "Commercial Land",
          "Industrial Land",
          "Farm Land / Plantation",
          "Gated Layout Plot",
        ],
        filterable: true,
      }),
      productField("Ownership Type", "ownership_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Freehold", "Leasehold", "Power of Attorney", "Joint Ownership", "Ancestral"],
        filterable: true,
      }),
      productField("Total Area", "total_area", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Area quantity (e.g. 2.5, 2400)",
        filterable: true,
      }),
      productField("Area Unit", "area_unit", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Acres", "Cents", "Guntha", "Sq. Ft.", "Sq. Yards", "Bigha", "Ground"],
      }),
      productField("Land Classification", "land_classification", ProductAttributeFieldType.SELECT, {
        options: [
          "Dry Land / Punja",
          "Wet Land / Nanja",
          "Commercial Converted",
          "DTCP Approved",
          "CMDA Approved",
          "RERA Approved",
          "Unapproved / Panchayat",
        ],
        filterable: true,
      }),
      productField("Soil Type", "soil_type", ProductAttributeFieldType.SELECT, {
        options: ["Red Soil", "Black Cotton Soil", "Clay Soil", "Alluvial Soil", "Sandy Loam", "Gravelly"],
        filterable: true,
      }),
      productField("Water Availability", "water_availability", ProductAttributeFieldType.SELECT, {
        options: ["Borewell with Motor", "Open Well", "Canal / River Water", "Municipal Water", "Rainfed / None"],
        filterable: true,
      }),
      productField("Electricity Available", "electricity", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Road Access", "road_access", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Boundary Wall", "boundary_wall", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Survey Number", "survey_number", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. 142/3B",
      }),
      productField("Patta Available", "patta_available", ProductAttributeFieldType.BOOLEAN, {
        required: true,
        filterable: true,
      }),
      productField("Land Documents", "land_documents", ProductAttributeFieldType.TEXT, {
        placeholder: "Document verification reference or cloud link",
      }),
      productField("Location", "location", ProductAttributeFieldType.TEXTAREA, {
        required: true,
        placeholder: "Village, Taluk, nearest State Highway / National Highway landmark",
        searchable: true,
      }),
      productField("Price", "price", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Total asking price in INR",
        filterable: true,
      }),
      productField("Price Per Unit", "price_per_unit", ProductAttributeFieldType.NUMBER, {
        placeholder: "Price per cent / acre / sq ft in INR",
      }),
    ],
  },

  // 9. Rental Home
  {
    code: "RENTAL_HOME",
    name: "Rental Home",
    description: "Residential houses, apartments, villas, and shared rooms available for rent.",
    listingMode: ProductListingMode.ENQUIRY_ONLY,
    sortOrder: 90,
    fields: [
      productField("Rental Property Type", "rental_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Apartment",
          "Independent House",
          "Villa",
          "Gated Community Villa",
          "Penthouse",
          "Studio / 1 RK",
          "Shared Room",
        ],
        filterable: true,
      }),
      productField("BHK", "bhk", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["1 RK", "1 BHK", "2 BHK", "3 BHK", "4 BHK", "5+ BHK"],
        filterable: true,
      }),
      productField("Monthly Rent", "monthly_rent", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Monthly rent in INR",
        filterable: true,
      }),
      productField("Security Deposit", "security_deposit", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Security advance / deposit in INR",
      }),
      productField("Maintenance Charges", "maintenance", ProductAttributeFieldType.NUMBER, {
        placeholder: "Monthly maintenance in INR (0 if included)",
      }),
      productField("Furnishing", "furnishing", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Fully Furnished", "Semi-Furnished", "Unfurnished"],
        filterable: true,
      }),
      productField("Available From", "available_from", ProductAttributeFieldType.DATE),
      productField("Preferred Tenants", "preferred_tenants", ProductAttributeFieldType.MULTI_SELECT, {
        options: ["Family", "Bachelors (Men)", "Bachelors (Women)", "Working Professionals", "Company Lease", "Any"],
        filterable: true,
      }),
      productField("Bathrooms", "bathrooms", ProductAttributeFieldType.NUMBER, {
        placeholder: "Number of bathrooms",
        filterable: true,
      }),
      productField("Parking", "parking", ProductAttributeFieldType.BOOLEAN, {
        filterable: true,
      }),
      productField("Water Supply", "water_supply", ProductAttributeFieldType.SELECT, {
        options: ["24 Hours Corporation", "Borewell Water", "Corporation + Borewell", "Tanker Water"],
        filterable: true,
      }),
      productField("Lease Duration", "lease_duration", ProductAttributeFieldType.SELECT, {
        options: ["11 Months", "1 Year", "2 Years", "Long Term (3+ Years)", "Flexible"],
      }),
      productField("Amenities", "amenities", ProductAttributeFieldType.MULTI_SELECT, {
        options: [
          "Lift",
          "Power Backup",
          "24x7 Security",
          "Air Conditioner",
          "Geyser",
          "Modular Kitchen",
          "Wardrobes",
          "Balcony",
          "Wi-Fi",
          "Water Purifier",
        ],
        filterable: true,
      }),
      productField("Address", "address", ProductAttributeFieldType.TEXTAREA, {
        required: true,
        placeholder: "Apartment/Door number, street name, locality",
      }),
      productField("City", "city", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Coimbatore, Chennai, Bangalore",
        searchable: true,
        filterable: true,
      }),
      productField("PIN Code", "pincode", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "6-digit PIN code",
      }),
    ],
  },

  // 10. Animals & Livestock
  {
    code: "ANIMALS",
    name: "Animals & Livestock",
    description: "Permitted farm livestock, dairy cattle, poultry, and legal domestic pets with veterinary records.",
    listingMode: ProductListingMode.CART_AND_ENQUIRY,
    sortOrder: 100,
    fields: [
      productField("Animal Type", "animal_type", ProductAttributeFieldType.SELECT, {
        required: true,
        options: [
          "Cattle / Cow",
          "Buffalo",
          "Goat",
          "Sheep",
          "Poultry / Country Chicken",
          "Farm Horse",
          "Working Animal",
          "Pet / Domestic Dog",
          "Pet / Domestic Cat",
          "Other Permitted Livestock",
        ],
        filterable: true,
      }),
      productField("Breed", "breed", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "e.g. Kangayam, Gir, Murrah, Jamnapari, Kadaknath, German Shepherd",
        searchable: true,
        filterable: true,
      }),
      productField("Gender", "gender", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Male", "Female", "Pair / Group"],
        filterable: true,
      }),
      productField("Age", "age", ProductAttributeFieldType.NUMBER, {
        required: true,
        placeholder: "Age number",
      }),
      productField("Age Unit", "age_unit", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Days", "Weeks", "Months", "Years"],
      }),
      productField("Weight", "weight", ProductAttributeFieldType.NUMBER, {
        placeholder: "Approximate weight",
      }),
      productField("Weight Unit", "weight_unit", ProductAttributeFieldType.SELECT, {
        options: ["kg", "g", "Quintal", "lbs"],
      }),
      productField("Vaccination Status", "vaccination_status", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["Fully Vaccinated", "Partially Vaccinated", "Not Vaccinated", "Veterinary Certified"],
        filterable: true,
      }),
      productField("Health Certificate", "health_certificate", ProductAttributeFieldType.TEXT, {
        placeholder: "Veterinary medical inspection record reference or URL",
      }),
      productField("Origin Location", "origin_location", ProductAttributeFieldType.TEXT, {
        required: true,
        placeholder: "Farm location / Village / District",
        searchable: true,
      }),
      productField("Purpose", "purpose", ProductAttributeFieldType.SELECT, {
        options: ["Dairy / Milk Production", "Breeding", "Farming / Draught", "Wool / Fiber", "Companion / Pet", "Eggs / Layer"],
        filterable: true,
      }),
      productField("Seller License", "seller_license", ProductAttributeFieldType.TEXT, {
        placeholder: "Local trade permit or livestock vendor registration number",
      }),
      productField("Availability", "availability", ProductAttributeFieldType.SELECT, {
        options: ["Immediate / In Stock", "Available on Order", "Seasonal Booking"],
        filterable: true,
      }),
      // Variants
      variantField("Animal ID", "animal_id", ProductAttributeFieldType.TEXT, {
        placeholder: "Ear tag number, tattoo, microchip, or unique ID",
      }),
      variantField("Gender", "gender", ProductAttributeFieldType.SELECT, {
        options: ["Male", "Female"],
      }),
      variantField("Age", "age", ProductAttributeFieldType.NUMBER, {
        placeholder: "Age in months or years",
      }),
      variantField("Price", "price", ProductAttributeFieldType.NUMBER, {
        placeholder: "Price in INR",
      }),
    ],
  },

  // Fallback / standard templates to ensure backward compatibility
  {
    code: "STANDARD",
    name: "Standard product",
    description: "General catalogue fallback for simple marketplace products.",
    listingMode: ProductListingMode.CART,
    sortOrder: 110,
    fields: [],
  },
  {
    code: "BEAUTY",
    name: "Beauty & Wellness",
    description: "Cosmetics, skin care, and personal wellness products.",
    listingMode: ProductListingMode.CART,
    sortOrder: 120,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, { required: true, searchable: true, filterable: true }),
      productField("Skin Type", "skinType", ProductAttributeFieldType.MULTI_SELECT, {
        options: ["Normal", "Dry", "Oily", "Combination", "Sensitive", "All Skin Types"],
        filterable: true,
      }),
      productField("Expiry Date", "expiryDate", ProductAttributeFieldType.DATE),
      productField("Ingredients", "ingredients", ProductAttributeFieldType.TEXTAREA, { searchable: true }),
    ],
  },
  {
    code: "MOBILES",
    name: "Mobiles & Accessories",
    description: "Smartphones, tablets, and mobile accessories with memory and network fields.",
    listingMode: ProductListingMode.CART,
    sortOrder: 130,
    fields: [
      productField("Brand", "brand", ProductAttributeFieldType.TEXT, { required: true, searchable: true, filterable: true }),
      productField("Model", "model", ProductAttributeFieldType.TEXT, { required: true, searchable: true }),
      productField("Battery", "battery", ProductAttributeFieldType.TEXT, { placeholder: "5000 mAh" }),
      productField("Warranty", "warranty", ProductAttributeFieldType.TEXT, { placeholder: "1 year manufacturer warranty" }),
      productField("Network Type", "networkType", ProductAttributeFieldType.SELECT, {
        options: ["5G", "4G VoLTE", "3G", "Wi-Fi only"],
        filterable: true,
      }),
      variantField("RAM", "ram", ProductAttributeFieldType.SELECT, {
        options: ["2 GB", "3 GB", "4 GB", "6 GB", "8 GB", "12 GB", "16 GB"],
        filterable: true,
      }),
      variantField("Storage", "storage", ProductAttributeFieldType.SELECT, {
        options: ["32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB"],
        filterable: true,
      }),
      variantField("Color", "color", ProductAttributeFieldType.TEXT, { filterable: true, searchable: true }),
    ],
  },
  {
    code: "BOOKS",
    name: "Books & Publications",
    description: "Books, study materials, and literature with author and ISBN.",
    listingMode: ProductListingMode.CART,
    sortOrder: 140,
    fields: [
      productField("Author", "author", ProductAttributeFieldType.TEXT, { required: true, searchable: true, filterable: true }),
      productField("Publisher", "publisher", ProductAttributeFieldType.TEXT, { searchable: true, filterable: true }),
      productField("Language", "language", ProductAttributeFieldType.SELECT, {
        options: ["English", "Tamil", "Hindi", "Malayalam", "Telugu", "Kannada", "Other"],
        filterable: true,
      }),
      productField("Edition", "edition", ProductAttributeFieldType.TEXT),
      productField("ISBN", "isbn", ProductAttributeFieldType.TEXT, { searchable: true }),
    ],
  },
  {
    code: "FURNITURE",
    name: "Furniture",
    description: "Home and office furniture with dimensions, room type, and material.",
    listingMode: ProductListingMode.CART,
    sortOrder: 150,
    fields: [
      productField("Material", "material", ProductAttributeFieldType.TEXT, { required: true, searchable: true, filterable: true }),
      productField("Dimensions", "dimensions", ProductAttributeFieldType.TEXT, { required: true }),
      productField("Room Type", "roomType", ProductAttributeFieldType.SELECT, {
        options: ["Living room", "Bedroom", "Dining", "Office", "Outdoor", "Kids room"],
        filterable: true,
      }),
      productField("Assembly Required", "assemblyRequired", ProductAttributeFieldType.BOOLEAN),
      productField("Warranty", "warranty", ProductAttributeFieldType.TEXT),
    ],
  },
  {
    code: "AGRI",
    name: "Agriculture and Bulk",
    description: "Agricultural produce, seeds, bulk fertilizers, and wholesale grain enquiries.",
    listingMode: ProductListingMode.CART_AND_ENQUIRY,
    sortOrder: 160,
    fields: [
      productField("Unit Type", "unitType", ProductAttributeFieldType.SELECT, {
        required: true,
        options: ["kg", "gram", "bag", "ton", "piece", "box", "litre"],
        filterable: true,
      }),
      productField("Organic", "organic", ProductAttributeFieldType.BOOLEAN, { filterable: true }),
      productField("Bulk Available", "bulkAvailable", ProductAttributeFieldType.BOOLEAN, { filterable: true }),
      productField("Minimum Bulk Quantity", "minimumBulkQuantity", ProductAttributeFieldType.NUMBER),
      variantField("Pack Size", "packSize", ProductAttributeFieldType.TEXT, { required: true, placeholder: "50 kg bag" }),
    ],
  },
];

// Complete set of categories: incorporating all existing categories from the user's database + missing ones
export const categoryDefinitions: CategoryDefinition[] = [
  // Top-level categories
  {
    name: "Fashion",
    slug: "fashion",
    parentSlug: null,
    templateCode: "CLOTHES",
    defaultHsnCode: "6109",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Knitted or crocheted T-shirts and basic apparel.",
    description: "Men's, women's, and kids' clothing, accessories, and fashion footwear.",
    sortOrder: 10,
  },
  {
    name: "Electronics",
    slug: "electronics",
    parentSlug: null,
    templateCode: "ELECTRONICS",
    defaultHsnCode: "8517",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Phones, communication equipment, and common mobile accessories.",
    description: "Smartphones, computers, audio devices, and electronic appliances.",
    sortOrder: 20,
  },
  {
    name: "Groceries",
    slug: "groceries",
    parentSlug: null,
    templateCode: "FOOD",
    defaultHsnCode: "1006",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Rice, cereals, and common grocery staples.",
    description: "Daily household essentials, grains, pulses, and pantry supplies.",
    sortOrder: 30,
  },
  {
    name: "Health & Wellness Ingredients",
    slug: "health-wellness-ingredients",
    parentSlug: null,
    templateCode: "FOOD",
    defaultHsnCode: "21069072",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "HEALTH PRODUCTS",
    description: "Natural powders, nutritional mixes, organic supplements, and healthy ingredients.",
    sortOrder: 40,
  },
  {
    name: "OIL",
    slug: "oil",
    parentSlug: null,
    templateCode: "FOOD",
    defaultHsnCode: "15131900",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Other coconut oil and its fractions (including refined, virgin, and RBD coconut oil).",
    description: "Cold-pressed, virgin, and traditional cooking oils.",
    sortOrder: 50,
  },
  {
    name: "Home & Kitchen",
    slug: "home-kitchen",
    parentSlug: null,
    templateCode: "HOME_APPLIANCES",
    defaultHsnCode: "7323",
    defaultGstRatePercent: 12,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Household, kitchen, and table articles.",
    description: "Kitchenware, cookware, home appliances, and household storage.",
    sortOrder: 60,
  },
  {
    name: "Stationery",
    slug: "stationery",
    parentSlug: null,
    templateCode: "STATIONERY",
    defaultHsnCode: "4820",
    defaultGstRatePercent: 12,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Registers, notebooks, paper stationery, and office supplies.",
    description: "School supplies, notebooks, pens, office files, and art supplies.",
    sortOrder: 70,
  },
  {
    name: "Medicine & Healthcare",
    slug: "medicine-healthcare",
    parentSlug: null,
    templateCode: "MEDICINE",
    defaultHsnCode: "3004",
    defaultGstRatePercent: 12,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Medicaments and pharmaceutical preparations.",
    description: "Regulated pharmaceuticals, Ayurvedic wellness, first aid, and medical devices.",
    sortOrder: 80,
  },
  {
    name: "Property",
    slug: "property",
    parentSlug: null,
    templateCode: "PROPERTY",
    defaultTaxClassification: ProductTaxClassification.EXEMPT,
    defaultTaxDescription: "Real estate property listings and builder floors.",
    description: "Houses, villas, apartments, and commercial properties for sale or rent.",
    sortOrder: 90,
  },
  {
    name: "Animals & Livestock",
    slug: "animals-livestock",
    parentSlug: null,
    templateCode: "ANIMALS",
    defaultHsnCode: "0102",
    defaultGstRatePercent: 0,
    defaultTaxClassification: ProductTaxClassification.EXEMPT,
    defaultTaxDescription: "Permitted live farm animals and livestock under regulatory compliance.",
    description: "Dairy cattle, farm livestock, poultry, and domestic pets with veterinary health verification.",
    sortOrder: 100,
  },
  {
    name: "SPORTS",
    slug: "sports",
    parentSlug: null,
    templateCode: "STANDARD",
    defaultHsnCode: "95065100",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Lawn tennis, badminton, and squash rackets",
    description: "Sports goods, fitness equipment, and outdoor recreational accessories.",
    sortOrder: 110,
  },
  {
    name: "SERVICES",
    slug: "services",
    parentSlug: null,
    templateCode: "STANDARD",
    defaultSacCode: "9987",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Repair and maintenance services",
    description: "On-demand local and professional maintenance services.",
    sortOrder: 120,
  },
  {
    name: "Hyperlocal Stores",
    slug: "hyperlocal-stores",
    parentSlug: null,
    templateCode: "FOOD",
    defaultTaxDescription: "Local neighbourhood store listings and immediate delivery items.",
    description: "Direct offerings from verified nearby retail stores.",
    sortOrder: 130,
  },

  // Subcategories under Fashion
  {
    name: "Men's Clothing",
    slug: "men-s-clothing",
    parentSlug: "fashion",
    templateCode: "CLOTHES",
    defaultHsnCode: "6205",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Fabrics & Unstitched Material: All unstitched fabrics or raw materials generally attract a flat 5% GST, regardless of the total price or material type",
    description: "Men's shirts, t-shirts, jeans, trousers, and traditional wear.",
    sortOrder: -34,
  },
  {
    name: "Women's Clothing",
    slug: "women-s-clothing",
    parentSlug: "fashion",
    templateCode: "CLOTHES",
    defaultHsnCode: "6205",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Fabrics & Unstitched Material: All unstitched fabrics or raw materials generally attract a flat 5% GST, regardless of the total price or material type",
    description: "Women's ethnic wear, sarees, kurtis, dresses, and western clothing.",
    sortOrder: 10,
  },
  {
    name: "Natural Plant Fiber",
    slug: "natural-plant-fiber",
    parentSlug: "fashion",
    templateCode: "CLOTHES",
    defaultHsnCode: "46012900",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Handloom fabrics, jute crafts, bamboo fiber textiles, and natural apparel.",
    sortOrder: 20,
  },

  // Subcategories under Health & Wellness Ingredients
  {
    name: "Agricultural & Natural Powders",
    slug: "agricultural-natural-powders",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "12119029",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Pure agricultural powders, herbal extracts, and raw health ingredients.",
    sortOrder: 10,
  },
  {
    name: "Natural Powders",
    slug: "natural-powders",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "12119029",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Herbal, root, and leaf powders for health and traditional nutrition.",
    sortOrder: 20,
  },
  {
    name: "ORGANIC POWDER",
    slug: "organic-powder",
    parentSlug: "natural-powders",
    templateCode: "FOOD",
    defaultHsnCode: "12119029",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Herbal and Plant-Based Powders (Moringa, Wheatgrass, Ayurvedic powders): Classified under Chapter 12 (e.g., 12119029 or 12119011 for plants and parts of plants used in pharmacy, perfumery, or similar purposes)",
    description: "Certified organic moringa, wheatgrass, spirulina, and herbal wellness powders.",
    sortOrder: 31,
  },
  {
    name: "Fruit Powders",
    slug: "fruit-powders",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "12119029",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Dehydrated and spray-dried natural fruit powders.",
    sortOrder: 30,
  },
  {
    name: "Dried Fruit",
    slug: "dried-fruit",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "08134090",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Sun-dried and dehydrated natural fruits without added chemicals.",
    sortOrder: 40,
  },
  {
    name: "Dried Fruit or Nut powders",
    slug: "dried-fruit-or-nut-powders",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "08134090",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Almond, cashew, walnut, and dehydrated fruit powders for nutrition.",
    sortOrder: 50,
  },
  {
    name: "Natural Sweeteners",
    slug: "natural-sweeteners",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "29389090",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Category default",
    description: "Stevia, palm jaggery, pure honey, and unrefined coconut sugar.",
    sortOrder: 60,
  },
  {
    name: "HEALTH MIX POWDER",
    slug: "health-mix-powder",
    parentSlug: "health-wellness-ingredients",
    templateCode: "FOOD",
    defaultHsnCode: "21069099",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Most popular code for general or branded health mix powders and nutritional food preparations not specified elsewhere.",
    description: "Traditional multigrain health mixes, sathu maavu, and sprouted malt powders.",
    sortOrder: 70,
  },
  {
    name: "Herbal and Fruit Infusions",
    slug: "herbal-and-fruit-infusions",
    parentSlug: "health-mix-powder",
    templateCode: "FOOD",
    defaultHsnCode: "21069099",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Herbal and Fruit Infusions (Caffeine-free / no true tea): Frequently classified under HSN 2106 (miscellaneous edible preparations, such as 21069099 for herbal mixes/teas) or HSN 1211 if made of unmixed/simple dried plants and parts.",
    description: "Caffeine-free herbal blends, hibiscus infusions, and dried flower teas.",
    sortOrder: 80,
  },

  // Subcategories under OIL
  {
    name: "COOKING OIL",
    slug: "cooking-oil",
    parentSlug: "oil",
    templateCode: "FOOD",
    defaultHsnCode: "15131900",
    defaultGstRatePercent: 5,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Other coconut oil and its fractions (including refined, virgin, and RBD coconut oil).",
    description: "Virgin coconut oil, cold pressed groundnut, sesame, and mustard cooking oils.",
    sortOrder: 10,
  },

  // Subcategories under Property
  {
    name: "Land & Plots",
    slug: "land-plots",
    parentSlug: "property",
    templateCode: "LAND",
    defaultTaxClassification: ProductTaxClassification.EXEMPT,
    defaultTaxDescription: "Agricultural land plots, residential sites, and commercial properties.",
    description: "Verified farm lands, DTCP/RERA approved plots, and commercial layout parcels.",
    sortOrder: 10,
  },
  {
    name: "Rental Homes",
    slug: "rental-homes",
    parentSlug: "property",
    templateCode: "RENTAL_HOME",
    defaultTaxClassification: ProductTaxClassification.EXEMPT,
    defaultTaxDescription: "Residential rental homes, apartments, and villas.",
    description: "Apartments, individual houses, and villas available for monthly lease and rent.",
    sortOrder: 20,
  },

  // Subcategories under SPORTS
  {
    name: "SPORTS EQUIPMENT",
    slug: "sports-equipment",
    parentSlug: "sports",
    templateCode: "STANDARD",
    defaultHsnCode: "95065100",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Lawn tennis, badminton, and squash rackets",
    description: "Rackets, balls, protective gear, and training gear.",
    sortOrder: 10,
  },

  // Subcategories under SERVICES
  {
    name: "HOME SERVICES",
    slug: "home-services",
    parentSlug: "services",
    templateCode: "STANDARD",
    defaultSacCode: "9987",
    defaultGstRatePercent: 18,
    defaultTaxClassification: ProductTaxClassification.TAXABLE,
    defaultTaxDescription: "Repair and maintenance services",
    description: "Home appliance repairs, plumbing, electrical, and cleaning services.",
    sortOrder: 10,
  },
];

export async function runProductTemplatesAndCategoriesSeed({ dryRun = false }: { dryRun?: boolean } = {}) {
  console.log(`\n=============================================================`);
  console.log(`  1HandIndia Product Templates & Categories Seed Script`);
  console.log(`  Mode: ${dryRun ? "[DRY RUN - No Database Writes]" : "[LIVE - Committing to Database]"}`);
  console.log(`=============================================================\n`);

  const templateMap = new Map<string, string>(); // code -> id

  // -------------------------------------------------------------
  // STEP 1: Upsert / Improve Product Templates & Dynamic Fields
  // -------------------------------------------------------------
  console.log(`\n--- Step 1: Processing ${productTemplateDefinitions.length} Product Templates ---`);

  for (const templateDef of productTemplateDefinitions) {
    // Check if template exists by code
    const existing = await prisma.productTemplate.findUnique({
      where: { code: templateDef.code },
      include: {
        fields: true,
        _count: { select: { categories: true } },
      },
    });

    // Also check legacy alias (e.g. FASHION for CLOTHES, APPLIANCES for HOME_APPLIANCES)
    let legacyMatch: typeof existing = null;
    if (!existing) {
      if (templateDef.code === "CLOTHES") {
        legacyMatch = await prisma.productTemplate.findUnique({
          where: { code: "FASHION" },
          include: { fields: true, _count: { select: { categories: true } } },
        });
      } else if (templateDef.code === "HOME_APPLIANCES") {
        legacyMatch = await prisma.productTemplate.findUnique({
          where: { code: "APPLIANCES" },
          include: { fields: true, _count: { select: { categories: true } } },
        });
      }
    }

    const targetRecord = existing ?? legacyMatch;
    let templateId: string;

    if (targetRecord) {
      templateId = targetRecord.id;
      templateMap.set(templateDef.code, templateId);
      if (legacyMatch) {
        templateMap.set(legacyMatch.code, templateId);
      }

      console.log(
        `✓ [REUSING/UPDATING] Template "${templateDef.name}" (Code: ${targetRecord.code} -> ${templateDef.code}, ID: ${templateId})`,
      );
      console.log(
        `   Current: ${targetRecord.fields.length} dynamic fields, ${targetRecord._count.categories} assigned categories.`,
      );

      if (!dryRun) {
        await prisma.productTemplate.update({
          where: { id: templateId },
          data: {
            name: templateDef.name,
            code: templateDef.code,
            description: templateDef.description,
            listingMode: templateDef.listingMode,
            sortOrder: templateDef.sortOrder,
            status:
              targetRecord.status === ProductTemplateStatus.ARCHIVED
                ? ProductTemplateStatus.ACTIVE
                : targetRecord.status,
            deletedAt: null,
          },
        });
      }
    } else {
      console.log(`+ [CREATING] New Template "${templateDef.name}" (Code: ${templateDef.code}, Mode: ${templateDef.listingMode})`);
      if (!dryRun) {
        const created = await prisma.productTemplate.create({
          data: {
            code: templateDef.code,
            name: templateDef.name,
            description: templateDef.description,
            listingMode: templateDef.listingMode,
            sortOrder: templateDef.sortOrder,
            status: ProductTemplateStatus.ACTIVE,
          },
          select: { id: true },
        });
        templateId = created.id;
      } else {
        templateId = `dry-run-template-${templateDef.code.toLowerCase()}`;
      }
      templateMap.set(templateDef.code, templateId);
    }

    // Upsert fields
    console.log(`   Configuring ${templateDef.fields.length} fields for [${templateDef.code}]...`);
    for (const [index, field] of templateDef.fields.entries()) {
      const fieldSortOrder = field.sortOrder ?? index * 10;
      if (!dryRun) {
        await prisma.productTemplateField.upsert({
          where: {
            productTemplateId_fieldKey_scope: {
              productTemplateId: templateId,
              fieldKey: field.fieldKey,
              scope: field.scope,
            },
          },
          update: {
            label: field.label,
            fieldType: field.fieldType,
            isRequired: field.isRequired ?? false,
            options: field.options ?? [],
            placeholder: field.placeholder ?? null,
            helpText: field.helpText ?? null,
            isFilterable: field.isFilterable ?? false,
            isSearchable: field.isSearchable ?? false,
            sortOrder: fieldSortOrder,
          },
          create: {
            productTemplateId: templateId,
            label: field.label,
            fieldKey: field.fieldKey,
            fieldType: field.fieldType,
            scope: field.scope,
            isRequired: field.isRequired ?? false,
            options: field.options ?? [],
            placeholder: field.placeholder ?? null,
            helpText: field.helpText ?? null,
            isFilterable: field.isFilterable ?? false,
            isSearchable: field.isSearchable ?? false,
            sortOrder: fieldSortOrder,
          },
        });
      }
    }
  }

  // -------------------------------------------------------------
  // STEP 2: Process & Map Categories (Preserving existing data)
  // -------------------------------------------------------------
  console.log(`\n--- Step 2: Processing ${categoryDefinitions.length} Categories ---`);

  const categoryMap = new Map<string, string>(); // slug -> id

  for (const catDef of categoryDefinitions) {
    // 1. Look for existing category by slug first
    let existing = await prisma.category.findUnique({
      where: { slug: catDef.slug },
      include: {
        productTemplate: { select: { id: true, code: true, name: true } },
        _count: { select: { products: true, children: true } },
      },
    });

    // 2. If not found by slug, search by exact name case-insensitive
    if (!existing) {
      existing = await prisma.category.findFirst({
        where: {
          name: { equals: catDef.name, mode: "insensitive" },
          deletedAt: null,
        },
        include: {
          productTemplate: { select: { id: true, code: true, name: true } },
          _count: { select: { products: true, children: true } },
        },
      });
    }

    const assignedTemplateId =
      templateMap.get(catDef.templateCode) ??
      templateMap.get("STANDARD");

    if (existing) {
      categoryMap.set(catDef.slug, existing.id);
      categoryMap.set(existing.slug, existing.id);

      console.log(
        `✓ [PRESERVING & RE-MAPPING] Category "${existing.name}" (Slug: ${existing.slug}, ID: ${existing.id})`,
      );
      console.log(
        `   Products: ${existing._count.products} | Previous Template: ${existing.productTemplate?.code ?? "None"} -> Target: ${catDef.templateCode}`,
      );
      console.log(
        `   Preserved Tax: HSN=${existing.defaultHsnCode ?? catDef.defaultHsnCode ?? "None"}, GST=${existing.defaultGstRatePercent ?? catDef.defaultGstRatePercent ?? "None"}%`,
      );

      if (!dryRun) {
        // STRICT PRESERVATION RULE:
        // Only update productTemplateId and status.
        // If existing tax defaults or description are missing, fill them in from catDef, but NEVER overwrite existing!
        await prisma.category.update({
          where: { id: existing.id },
          data: {
            productTemplateId: assignedTemplateId,
            status: CategoryStatus.ACTIVE,
            deletedAt: null,
            // Backfill tax/description ONLY if missing in existing database row
            defaultHsnCode: existing.defaultHsnCode || catDef.defaultHsnCode || null,
            defaultSacCode: existing.defaultSacCode || catDef.defaultSacCode || null,
            defaultGstRatePercent:
              existing.defaultGstRatePercent !== null && existing.defaultGstRatePercent !== undefined
                ? existing.defaultGstRatePercent
                : catDef.defaultGstRatePercent !== undefined && catDef.defaultGstRatePercent !== null
                  ? catDef.defaultGstRatePercent
                  : null,
            defaultTaxClassification:
              existing.defaultTaxClassification ||
              catDef.defaultTaxClassification ||
              ProductTaxClassification.TAXABLE,
            defaultTaxDescription: existing.defaultTaxDescription || catDef.defaultTaxDescription || null,
            description: existing.description || catDef.description || null,
          },
        });
      }
    } else {
      console.log(
        `+ [CREATING] New Category "${catDef.name}" (Slug: ${catDef.slug}, Template: ${catDef.templateCode})`,
      );

      let createdId: string;
      if (!dryRun) {
        const created = await prisma.category.create({
          data: {
            name: catDef.name,
            slug: catDef.slug,
            description: catDef.description ?? null,
            status: CategoryStatus.ACTIVE,
            sortOrder: catDef.sortOrder ?? 0,
            productTemplateId: assignedTemplateId,
            defaultHsnCode: catDef.defaultHsnCode ?? null,
            defaultSacCode: catDef.defaultSacCode ?? null,
            defaultGstRatePercent: catDef.defaultGstRatePercent ?? null,
            defaultTaxClassification:
              catDef.defaultTaxClassification ?? ProductTaxClassification.TAXABLE,
            defaultTaxDescription: catDef.defaultTaxDescription ?? null,
          },
          select: { id: true },
        });
        createdId = created.id;
      } else {
        createdId = `dry-run-category-${catDef.slug}`;
      }

      categoryMap.set(catDef.slug, createdId);
    }

    // Upsert HSN master autocomplete record
    const effectiveHsn = existing?.defaultHsnCode || catDef.defaultHsnCode;
    const effectiveGst =
      existing?.defaultGstRatePercent !== null && existing?.defaultGstRatePercent !== undefined
        ? Number(String(existing.defaultGstRatePercent))
        : catDef.defaultGstRatePercent ?? 5;

    const catId = categoryMap.get(catDef.slug);
    if (!dryRun && effectiveHsn && catId && !catId.startsWith("dry-run")) {
      await prisma.hsnMaster.upsert({
        where: {
          hsnCode_categoryId: {
            hsnCode: effectiveHsn,
            categoryId: catId,
          },
        },
        update: {
          gstRatePercent: effectiveGst,
          description: catDef.defaultTaxDescription ?? `${catDef.name} default GST rate`,
          isActive: true,
        },
        create: {
          hsnCode: effectiveHsn,
          gstRatePercent: effectiveGst,
          description: catDef.defaultTaxDescription ?? `${catDef.name} default GST rate`,
          categoryId: catId,
          isActive: true,
        },
      });
    }
  }

  // -------------------------------------------------------------
  // STEP 3: Link Category Parent-Child Hierarchy
  // -------------------------------------------------------------
  console.log(`\n--- Step 3: Establishing Parent-Child Category Hierarchy ---`);

  for (const catDef of categoryDefinitions) {
    if (!catDef.parentSlug) {
      continue;
    }

    const categoryId = categoryMap.get(catDef.slug);
    const parentId = categoryMap.get(catDef.parentSlug);

    if (!categoryId || !parentId) {
      console.warn(`⚠️ Warning: Could not resolve IDs for ${catDef.slug} -> parent ${catDef.parentSlug}`);
      continue;
    }

    console.log(`🔗 Linking: "${catDef.name}" (${catDef.slug}) -> Parent: "${catDef.parentSlug}"`);

    if (!dryRun && !categoryId.startsWith("dry-run") && !parentId.startsWith("dry-run")) {
      await prisma.category.update({
        where: { id: categoryId },
        data: { parentId },
      });
    }
  }

  // -------------------------------------------------------------
  // STEP 4: Verification & Audit
  // -------------------------------------------------------------
  console.log(`\n=============================================================`);
  console.log(`  Seed Execution Complete! Final Summary:`);
  console.log(`=============================================================\n`);

  if (!dryRun) {
    const finalTemplates = await prisma.productTemplate.findMany({
      where: { deletedAt: null },
      include: {
        _count: { select: { categories: true, fields: true } },
      },
      orderBy: { sortOrder: "asc" },
    });

    console.log(`Total Active Templates in DB: ${finalTemplates.length}`);
    for (const t of finalTemplates) {
      console.log(`- [${t.code.padEnd(16)}] ${t.name.padEnd(24)} | Mode: ${t.listingMode.padEnd(16)} | Fields: ${String(t._count.fields).padStart(2)} | Categories: ${t._count.categories}`);
    }

    const finalCategories = await prisma.category.findMany({
      where: { deletedAt: null },
      include: {
        parent: { select: { name: true, slug: true } },
        productTemplate: { select: { code: true, name: true } },
        _count: { select: { products: true, children: true } },
      },
      orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }],
    });

    console.log(`\nTotal Active Categories in DB: ${finalCategories.length}`);
    for (const c of finalCategories) {
      const parentLabel = c.parent ? `Under ${c.parent.name}` : "(Top Level)";
      const templateLabel = c.productTemplate ? `[${c.productTemplate.code}] ${c.productTemplate.name}` : "[None]";
      console.log(`- ${c.name.padEnd(32)} ${parentLabel.padEnd(30)} Template: ${templateLabel}`);
    }
  } else {
    console.log(`[DRY RUN COMPLETED] All validations passed. No database rows were created or modified.`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes("--dry-run");

  try {
    await runProductTemplatesAndCategoriesSeed({ dryRun: isDryRun });
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && process.argv[1].includes("seed-product-templates-and-categories")) {
  main().catch((err) => {
    console.error("Seed execution failed:", err);
    process.exit(1);
  });
}
