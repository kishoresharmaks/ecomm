/* global console, process */
import { chromium } from "@playwright/test";
import path from "node:path";

const OUTPUT_DIR_PHONE = path.resolve("apps/mobile-seller/playstore-assets/phone");
const OUTPUT_DIR_TABLET = path.resolve("apps/mobile-seller/playstore-assets/tablet");

const SCREENS = [
  {
    filename: "01-dashboard.png",
    title: "Real-Time Sales & Revenue",
    subtitle: "Track daily sales, pending orders, and catalog growth at a glance",
    screenContent: `
      <!-- App Header -->
      <div style="background: #ffffff; padding: 16px 20px; border-bottom: 1px solid #F2F4F7; display: flex; align-items: center; justify-content: space-between;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <div style="width: 40px; height: 40px; border-radius: 10px; background: #ED3500; display: flex; align-items: center; justify-content: center; color: #ffffff; font-weight: 800; font-size: 20px;">1H</div>
          <div>
            <div style="font-size: 13px; color: #667085; font-weight: 500;">Welcome back</div>
            <div style="font-size: 18px; color: #101828; font-weight: 700;">1HandIndia Seller Hub</div>
          </div>
        </div>
        <div style="background: #ECFDF3; color: #027A48; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 12px;">Verified Active</div>
      </div>

      <!-- Content Area -->
      <div style="padding: 20px; display: flex; flex-direction: column; gap: 16px;">
        <!-- Banner Card -->
        <div style="background: linear-gradient(135deg, #101828 0%, #1D2939 100%); border-radius: 16px; padding: 20px; color: #ffffff;">
          <div style="font-size: 13px; color: #98A2B3; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Net Sales This Month</div>
          <div style="font-size: 34px; font-weight: 800; margin: 6px 0 12px; color: #ffffff;">₹1,84,250<span style="font-size: 20px; font-weight: 500; color: #D0D5DD;">.00</span></div>
          <div style="display: flex; gap: 8px;">
            <span style="background: rgba(18, 183, 106, 0.2); color: #75E0A7; font-size: 12px; font-weight: 600; padding: 4px 8px; border-radius: 6px;">↑ +18.4% vs last month</span>
            <span style="background: rgba(255, 255, 255, 0.1); color: #EAECF0; font-size: 12px; font-weight: 500; padding: 4px 8px; border-radius: 6px;">48 Orders</span>
          </div>
        </div>

        <!-- 4-Grid Metrics -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 12px; padding: 16px;">
            <div style="font-size: 12px; color: #667085; font-weight: 500;">Pending Fulfilment</div>
            <div style="font-size: 24px; font-weight: 800; color: #ED3500; margin-top: 4px;">6 Orders</div>
            <div style="font-size: 11px; color: #F04438; margin-top: 4px;">Action required</div>
          </div>
          <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 12px; padding: 16px;">
            <div style="font-size: 12px; color: #667085; font-weight: 500;">Dispatched / Transit</div>
            <div style="font-size: 24px; font-weight: 800; color: #101828; margin-top: 4px;">12 Orders</div>
            <div style="font-size: 11px; color: #027A48; margin-top: 4px;">On-time delivery: 98%</div>
          </div>
          <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 12px; padding: 16px;">
            <div style="font-size: 12px; color: #667085; font-weight: 500;">Live Products</div>
            <div style="font-size: 24px; font-weight: 800; color: #101828; margin-top: 4px;">28 Items</div>
            <div style="font-size: 11px; color: #475467; margin-top: 4px;">In-stock catalog</div>
          </div>
          <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 12px; padding: 16px;">
            <div style="font-size: 12px; color: #667085; font-weight: 500;">Wallet Net Payable</div>
            <div style="font-size: 24px; font-weight: 800; color: #027A48; margin-top: 4px;">₹52,400</div>
            <div style="font-size: 11px; color: #12B76A; margin-top: 4px;">Available for payout</div>
          </div>
        </div>

        <!-- Quick Actions -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px;">
          <div style="font-size: 14px; font-weight: 700; color: #101828; margin-bottom: 12px;">Quick Operations</div>
          <div style="display: flex; gap: 10px;">
            <div style="flex: 1; background: #FFF4F0; border: 1px solid #FEDF89; border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 18px; margin-bottom: 4px;">📦</div>
              <div style="font-size: 12px; font-weight: 700; color: #ED3500;">Pack Orders</div>
            </div>
            <div style="flex: 1; background: #F8F9FA; border: 1px solid #EAECF0; border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 18px; margin-bottom: 4px;">🏷️</div>
              <div style="font-size: 12px; font-weight: 700; color: #344054;">Add Product</div>
            </div>
            <div style="flex: 1; background: #F8F9FA; border: 1px solid #EAECF0; border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 18px; margin-bottom: 4px;">💳</div>
              <div style="font-size: 12px; font-weight: 700; color: #344054;">Request Payout</div>
            </div>
          </div>
        </div>
      </div>
    `,
    activeTab: 0,
  },
  {
    filename: "02-orders.png",
    title: "Fast & Reliable Fulfilment",
    subtitle: "Manage orders, update shipment statuses, and track package deliveries",
    screenContent: `
      <!-- Header with Tabs -->
      <div style="background: #ffffff; border-bottom: 1px solid #F2F4F7; padding: 16px 20px 0;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <div style="font-size: 20px; font-weight: 800; color: #101828;">Order Fulfilment</div>
          <div style="background: #F2F4F7; color: #344054; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 20px;">Search Orders</div>
        </div>
        <div style="display: flex; gap: 16px; border-bottom: 2px solid transparent;">
          <div style="font-size: 13px; font-weight: 700; color: #ED3500; border-bottom: 2px solid #ED3500; padding-bottom: 10px;">All (48)</div>
          <div style="font-size: 13px; font-weight: 600; color: #667085; padding-bottom: 10px;">Confirmed (6)</div>
          <div style="font-size: 13px; font-weight: 600; color: #667085; padding-bottom: 10px;">Packed (4)</div>
          <div style="font-size: 13px; font-weight: 600; color: #667085; padding-bottom: 10px;">Shipped (8)</div>
        </div>
      </div>

      <!-- Order List -->
      <div style="padding: 16px 20px; display: flex; flex-direction: column; gap: 14px;">
        <!-- Order Card 1 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(16,24,40,0.05);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
            <div>
              <span style="font-size: 14px; font-weight: 800; color: #101828;">#IND-94821</span>
              <span style="font-size: 12px; color: #667085; margin-left: 8px;">• Today, 11:20 AM</span>
            </div>
            <span style="background: #FFF6ED; color: #C4320A; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 12px;">CONFIRMED</span>
          </div>
          <div style="font-size: 13px; color: #344054; margin-bottom: 8px; font-weight: 600;">Pure Mulberry Silk Handloom Saree (Maroon)</div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; color: #667085; margin-bottom: 12px;">
            <span>Qty: 1 • Standard Delivery</span>
            <span style="font-weight: 700; color: #101828; font-size: 14px;">₹3,499.00</span>
          </div>
          <div style="border-top: 1px solid #F2F4F7; padding-top: 10px; display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 11px; color: #667085;">Ship to: Ramesh K., Chennai (600028)</div>
            <button style="background: #ED3500; color: #ffffff; border: none; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 8px; cursor: pointer;">Mark Packed</button>
          </div>
        </div>

        <!-- Order Card 2 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(16,24,40,0.05);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
            <div>
              <span style="font-size: 14px; font-weight: 800; color: #101828;">#IND-94795</span>
              <span style="font-size: 12px; color: #667085; margin-left: 8px;">• Yesterday</span>
            </div>
            <span style="background: #EFF8FF; color: #175CD3; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 12px;">SHIPPED</span>
          </div>
          <div style="font-size: 13px; color: #344054; margin-bottom: 8px; font-weight: 600;">Handcrafted Bell Metal Lamp & Diya Set</div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; color: #667085; margin-bottom: 12px;">
            <span>Qty: 2 • BlueDart Express</span>
            <span style="font-weight: 700; color: #101828; font-size: 14px;">₹1,798.00</span>
          </div>
          <div style="border-top: 1px solid #F2F4F7; padding-top: 10px; display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 11px; color: #667085;">AWB: BLD8492019 • In Transit</div>
            <button style="background: #F2F4F7; color: #344054; border: none; font-size: 12px; font-weight: 600; padding: 6px 14px; border-radius: 8px; cursor: pointer;">Track</button>
          </div>
        </div>

        <!-- Order Card 3 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(16,24,40,0.05);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
            <div>
              <span style="font-size: 14px; font-weight: 800; color: #101828;">#IND-94760</span>
              <span style="font-size: 12px; color: #667085; margin-left: 8px;">• 16 Oct</span>
            </div>
            <span style="background: #ECFDF3; color: #027A48; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 12px;">DELIVERED</span>
          </div>
          <div style="font-size: 13px; color: #344054; margin-bottom: 8px; font-weight: 600;">Hand-painted Madhubani Wall Hanging</div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; color: #667085;">
            <span>Qty: 1 • Prepaid (Paid)</span>
            <span style="font-weight: 700; color: #027A48; font-size: 14px;">Settled to Wallet</span>
          </div>
        </div>
      </div>
    `,
    activeTab: 1,
  },
  {
    filename: "03-products.png",
    title: "Comprehensive Product Catalogue",
    subtitle: "Add products with variants, GST slabs, HSN codes, and photo uploads",
    screenContent: `
      <!-- Header -->
      <div style="background: #ffffff; border-bottom: 1px solid #F2F4F7; padding: 16px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
          <div>
            <div style="font-size: 20px; font-weight: 800; color: #101828;">Product Catalogue</div>
            <div style="font-size: 12px; color: #667085;">28 Active Products • 4 Categories</div>
          </div>
          <button style="background: #ED3500; color: #ffffff; border: none; font-size: 13px; font-weight: 700; padding: 8px 16px; border-radius: 10px; display: flex; align-items: center; gap: 6px;">+ Add Product</button>
        </div>
        <div style="background: #F9FAFB; border: 1px solid #D0D5DD; border-radius: 10px; padding: 8px 12px; font-size: 13px; color: #667085;">🔍 Search products by title, SKU, HSN...</div>
      </div>

      <!-- Product List -->
      <div style="padding: 16px 20px; display: flex; flex-direction: column; gap: 14px;">
        <!-- Product 1 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 14px; display: flex; gap: 14px;">
          <div style="width: 72px; height: 72px; border-radius: 10px; background: #FEE4E2; display: flex; align-items: center; justify-content: center; font-size: 28px;">🥻</div>
          <div style="flex: 1;">
            <div style="display: flex; justify-content: space-between;">
              <div style="font-size: 14px; font-weight: 700; color: #101828;">Pure Khadi Silk Saree</div>
              <span style="background: #ECFDF3; color: #027A48; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 8px; height: fit-content;">LIVE</span>
            </div>
            <div style="font-size: 11px; color: #667085; margin: 2px 0 6px;">SKU: KHD-SLK-01 • HSN: 5007 • GST: 5%</div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <span style="font-size: 15px; font-weight: 800; color: #101828;">₹3,499</span>
                <span style="font-size: 12px; color: #98A2B3; text-decoration: line-through; margin-left: 6px;">₹4,200</span>
              </div>
              <span style="font-size: 12px; font-weight: 600; color: #027A48;">Stock: 24 units</span>
            </div>
          </div>
        </div>

        <!-- Product 2 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 14px; display: flex; gap: 14px;">
          <div style="width: 72px; height: 72px; border-radius: 10px; background: #FEF0C7; display: flex; align-items: center; justify-content: center; font-size: 28px;">☕</div>
          <div style="flex: 1;">
            <div style="display: flex; justify-content: space-between;">
              <div style="font-size: 14px; font-weight: 700; color: #101828;">Ceramic Studio Coffee Mug Set</div>
              <span style="background: #ECFDF3; color: #027A48; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 8px; height: fit-content;">LIVE</span>
            </div>
            <div style="font-size: 11px; color: #667085; margin: 2px 0 6px;">SKU: CRM-MUG-04 • HSN: 6912 • GST: 12%</div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <span style="font-size: 15px; font-weight: 800; color: #101828;">₹899</span>
                <span style="font-size: 12px; color: #98A2B3; text-decoration: line-through; margin-left: 6px;">₹1,199</span>
              </div>
              <span style="font-size: 12px; font-weight: 600; color: #027A48;">Stock: 45 units</span>
            </div>
          </div>
        </div>

        <!-- Product 3 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 14px; display: flex; gap: 14px;">
          <div style="width: 72px; height: 72px; border-radius: 10px; background: #E0F2FE; display: flex; align-items: center; justify-content: center; font-size: 28px;">🪴</div>
          <div style="flex: 1;">
            <div style="display: flex; justify-content: space-between;">
              <div style="font-size: 14px; font-weight: 700; color: #101828;">Terracotta Indoor Planter Pot</div>
              <span style="background: #FFF6ED; color: #C4320A; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 8px; height: fit-content;">LOW STOCK</span>
            </div>
            <div style="font-size: 11px; color: #667085; margin: 2px 0 6px;">SKU: TRC-PLT-09 • HSN: 6914 • GST: 12%</div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <span style="font-size: 15px; font-weight: 800; color: #101828;">₹649</span>
              </div>
              <span style="font-size: 12px; font-weight: 700; color: #F04438;">Stock: 3 units</span>
            </div>
          </div>
        </div>
      </div>
    `,
    activeTab: 2,
  },
  {
    filename: "04-finance.png",
    title: "Transparent Finance & Payouts",
    subtitle: "Track statutory deductions, view statements, and withdraw directly to bank or UPI",
    screenContent: `
      <!-- Header -->
      <div style="background: #ffffff; border-bottom: 1px solid #F2F4F7; padding: 16px 20px;">
        <div style="font-size: 20px; font-weight: 800; color: #101828;">Finance & Wallet</div>
        <div style="font-size: 12px; color: #667085; margin-top: 2px;">Real-time ledger with statutory tax audit</div>
      </div>

      <div style="padding: 16px 20px; display: flex; flex-direction: column; gap: 14px;">
        <!-- Balance Card -->
        <div style="background: linear-gradient(135deg, #054F31 0%, #027A48 100%); border-radius: 16px; padding: 20px; color: #ffffff;">
          <div style="font-size: 12px; color: #A6F4C5; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Net Payable Balance</div>
          <div style="font-size: 36px; font-weight: 800; margin: 4px 0 16px; color: #ffffff;">₹52,400<span style="font-size: 20px; font-weight: 500; color: #D1FADF;">.00</span></div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 11px; color: #D1FADF;">✓ Eligible delivered orders settled</div>
            <button style="background: #ffffff; color: #027A48; border: none; font-size: 13px; font-weight: 800; padding: 8px 18px; border-radius: 8px; cursor: pointer;">Withdraw to Bank</button>
          </div>
        </div>

        <!-- Statutory Breakdown Card -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px;">
          <div style="font-size: 13px; font-weight: 700; color: #101828; margin-bottom: 10px;">Statutory Split (Last Cycle)</div>
          <div style="display: flex; flex-direction: column; gap: 8px; font-size: 12px;">
            <div style="display: flex; justify-content: space-between; color: #344054;">
              <span>Gross Sales (Paid)</span>
              <span style="font-weight: 700;">₹62,500.00</span>
            </div>
            <div style="display: flex; justify-content: space-between; color: #667085;">
              <span>Marketplace Commission (10%)</span>
              <span style="color: #F04438;">- ₹6,250.00</span>
            </div>
            <div style="display: flex; justify-content: space-between; color: #667085;">
              <span>GST on Commission (18%)</span>
              <span style="color: #F04438;">- ₹1,125.00</span>
            </div>
            <div style="display: flex; justify-content: space-between; color: #667085;">
              <span>TDS u/s 194O (1%)</span>
              <span style="color: #F04438;">- ₹625.00</span>
            </div>
            <div style="display: flex; justify-content: space-between; color: #667085;">
              <span>TCS under GST (1%)</span>
              <span style="color: #F04438;">- ₹625.00</span>
            </div>
            <div style="border-top: 1px solid #EAECF0; padding-top: 8px; display: flex; justify-content: space-between; font-weight: 800; color: #027A48; font-size: 13px;">
              <span>Net Settled Amount</span>
              <span>₹53,875.00</span>
            </div>
          </div>
        </div>

        <!-- Verified Bank Profile -->
        <div style="background: #F8F9FA; border: 1px solid #EAECF0; border-radius: 12px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 10px;">
            <div style="font-size: 20px;">🏦</div>
            <div>
              <div style="font-size: 13px; font-weight: 700; color: #101828;">HDFC Bank ••••4821</div>
              <div style="font-size: 11px; color: #667085;">IFSC: HDFC0001824 • Verified</div>
            </div>
          </div>
          <span style="background: #ECFDF3; color: #027A48; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 10px;">DEFAULT</span>
        </div>
      </div>
    `,
    activeTab: 3,
  },
  {
    filename: "05-b2b.png",
    title: "Wholesale B2B Enquiries",
    subtitle: "Receive bulk inquiries from verified buyers and submit custom quotations",
    screenContent: `
      <!-- Header -->
      <div style="background: #ffffff; border-bottom: 1px solid #F2F4F7; padding: 16px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <div style="font-size: 20px; font-weight: 800; color: #101828;">B2B Wholesale Hub</div>
            <div style="font-size: 12px; color: #667085; margin-top: 2px;">Direct bulk orders from verified business buyers</div>
          </div>
          <span style="background: #FFF4ED; color: #ED3500; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 12px;">3 New Enquiries</span>
        </div>
      </div>

      <div style="padding: 16px 20px; display: flex; flex-direction: column; gap: 14px;">
        <!-- B2B Card 1 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(16,24,40,0.05);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 14px; font-weight: 800; color: #101828;">Enquiry #B2B-1082</span>
            <span style="background: #FEF0C7; color: #B54708; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 10px;">ACTION NEEDED</span>
          </div>
          <div style="font-size: 13px; font-weight: 700; color: #344054; margin-bottom: 4px;">Buyer: Heritage Handlooms Ltd (GSTIN Verified)</div>
          <div style="font-size: 12px; color: #667085; margin-bottom: 10px;">Requested: 500 pcs • Pure Khadi Cotton Shirts (White/Blue)</div>
          <div style="background: #F9FAFB; border-radius: 8px; padding: 10px; font-size: 12px; color: #475467; margin-bottom: 12px;">
            "Looking for delivery by first week of next month. Please share unit pricing with GST for 500 units."
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 11px; color: #667085;">Target Budget: ₹2,50,000</div>
            <button style="background: #ED3500; color: #ffffff; border: none; font-size: 12px; font-weight: 700; padding: 7px 16px; border-radius: 8px; cursor: pointer;">Send Quotation</button>
          </div>
        </div>

        <!-- B2B Card 2 -->
        <div style="background: #ffffff; border: 1px solid #EAECF0; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(16,24,40,0.05);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 14px; font-weight: 800; color: #101828;">Enquiry #B2B-1076</span>
            <span style="background: #ECFDF3; color: #027A48; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 10px;">QUOTATION CONFIRMED</span>
          </div>
          <div style="font-size: 13px; font-weight: 700; color: #344054; margin-bottom: 4px;">Buyer: Blue Star Hospitality Ltd</div>
          <div style="font-size: 12px; color: #667085; margin-bottom: 8px;">Order: 200 Sets • Handcrafted Ceramic Tableware</div>
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px;">
            <span style="color: #027A48; font-weight: 700;">Purchase Order Value: ₹1,60,000</span>
            <button style="background: #F2F4F7; color: #344054; border: none; font-size: 12px; font-weight: 600; padding: 6px 14px; border-radius: 8px;">View PO</button>
          </div>
        </div>
      </div>
    `,
    activeTab: 4,
  },
];

function generatePhoneHtml(screen) {
  const tabs = [
    { label: "Dashboard", icon: "📊" },
    { label: "Orders", icon: "📦" },
    { label: "Products", icon: "🏷️" },
    { label: "Finance", icon: "💳" },
    { label: "B2B / More", icon: "🏢" },
  ];

  const bottomNavHtml = tabs
    .map((tab, idx) => {
      const active = idx === screen.activeTab;
      return `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 3px; color: ${active ? "#ED3500" : "#98A2B3"};">
          <div style="font-size: 20px;">${tab.icon}</div>
          <div style="font-size: 11px; font-weight: ${active ? "800" : "500"};">${tab.label}</div>
        </div>
      `;
    })
    .join("");

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
          body {
            width: 1080px;
            height: 1920px;
            background: linear-gradient(180deg, #FFF9F7 0%, #FFF0EB 35%, #F4F5F7 100%);
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 80px 48px 0;
            overflow: hidden;
            position: relative;
          }
          .header-container {
            text-align: center;
            max-width: 960px;
            margin-bottom: 60px;
          }
          .brand-pill {
            display: inline-block;
            background: rgba(237, 53, 0, 0.1);
            color: #ED3500;
            padding: 8px 20px;
            border-radius: 30px;
            font-size: 18px;
            font-weight: 800;
            letter-spacing: 1px;
            text-transform: uppercase;
            margin-bottom: 20px;
          }
          .title {
            font-size: 54px;
            font-weight: 900;
            color: #101828;
            line-height: 1.15;
            letter-spacing: -1px;
            margin-bottom: 16px;
          }
          .subtitle {
            font-size: 24px;
            color: #475467;
            font-weight: 500;
            line-height: 1.35;
          }
          /* Phone Mockup Frame */
          .phone-frame {
            width: 780px;
            height: 1480px;
            background: #101828;
            border-radius: 54px;
            padding: 14px;
            box-shadow: 0 35px 80px rgba(16, 24, 40, 0.25), 0 10px 30px rgba(237, 53, 0, 0.1);
            border: 4px solid #344054;
            display: flex;
            flex-direction: column;
            position: relative;
          }
          .phone-screen {
            width: 100%;
            height: 100%;
            background: #F8F9FA;
            border-radius: 42px;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            position: relative;
          }
          /* Phone Status Bar */
          .status-bar {
            height: 48px;
            background: #ffffff;
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 0 28px;
            font-size: 14px;
            font-weight: 700;
            color: #101828;
          }
          .island {
            width: 120px;
            height: 24px;
            background: #101828;
            border-radius: 12px;
          }
          /* Screen Viewport */
          .app-viewport {
            flex: 1;
            overflow: hidden;
            display: flex;
            flex-direction: column;
          }
          /* Bottom Tab Bar */
          .bottom-bar {
            height: 84px;
            background: #ffffff;
            border-top: 1px solid #EAECF0;
            display: flex;
            justify-content: space-around;
            align-items: center;
            padding: 0 16px;
          }
        </style>
      </head>
      <body>
        <div class="header-container">
          <div class="brand-pill">1HandIndia Seller Hub</div>
          <div class="title">${screen.title}</div>
          <div class="subtitle">${screen.subtitle}</div>
        </div>

        <div class="phone-frame">
          <div class="phone-screen">
            <div class="status-bar">
              <div>9:41</div>
              <div class="island"></div>
              <div>5G 100%</div>
            </div>
            <div class="app-viewport">
              ${screen.screenContent}
            </div>
            <div class="bottom-bar">
              ${bottomNavHtml}
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

async function main() {
  console.log("Launching browser for Play Store screenshot generation...");
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
  });

  // Generate Phone Screenshots (1080 x 1920, 9:16)
  for (const screen of SCREENS) {
    const html = generatePhoneHtml(screen);
    await page.setContent(html, { waitUntil: "networkidle" });
    const targetPath = path.join(OUTPUT_DIR_PHONE, screen.filename);
    await page.screenshot({ path: targetPath, type: "png" });
    console.log(`✓ Generated Phone Screenshot: ${targetPath}`);
  }

  // Generate Tablet Screenshots (1080 x 1920, 9:16) - Meets Google Play 7-inch tablet requirement
  for (const screen of SCREENS) {
    const html = generatePhoneHtml(screen);
    await page.setContent(html, { waitUntil: "networkidle" });
    const targetPath = path.join(OUTPUT_DIR_TABLET, screen.filename);
    await page.screenshot({ path: targetPath, type: "png" });
    console.log(`✓ Generated Tablet Screenshot: ${targetPath}`);
  }

  // Generate Feature Graphic (1024 x 500 px)
  const featureGraphicHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
          body {
            width: 1024px;
            height: 500px;
            background: linear-gradient(135deg, #101828 0%, #1D2939 50%, #0F172A 100%);
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 50px 70px;
            overflow: hidden;
            position: relative;
          }
          .circle-glow {
            position: absolute;
            width: 450px;
            height: 450px;
            border-radius: 50%;
            background: radial-gradient(circle, rgba(237, 53, 0, 0.35) 0%, rgba(237, 53, 0, 0) 70%);
            top: -50px;
            right: 150px;
            pointer-events: none;
          }
          .left-content {
            max-width: 580px;
            z-index: 2;
          }
          .badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            background: rgba(237, 53, 0, 0.15);
            border: 1px solid rgba(237, 53, 0, 0.4);
            color: #FF7A50;
            padding: 6px 16px;
            border-radius: 20px;
            font-size: 13px;
            font-weight: 700;
            letter-spacing: 0.5px;
            text-transform: uppercase;
            margin-bottom: 20px;
          }
          .title {
            font-size: 44px;
            font-weight: 900;
            color: #ffffff;
            line-height: 1.15;
            letter-spacing: -0.5px;
            margin-bottom: 14px;
          }
          .highlight {
            color: #ED3500;
          }
          .subtitle {
            font-size: 17px;
            color: #D0D5DD;
            line-height: 1.45;
            margin-bottom: 24px;
          }
          .features {
            display: flex;
            gap: 20px;
            color: #EAECF0;
            font-size: 13px;
            font-weight: 600;
          }
          .feat-item {
            display: flex;
            align-items: center;
            gap: 6px;
          }
          .right-visual {
            z-index: 2;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
          }
          .logo-box {
            width: 130px;
            height: 130px;
            border-radius: 32px;
            background: linear-gradient(135deg, #ED3500 0%, #D83000 100%);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            color: #ffffff;
            box-shadow: 0 20px 40px rgba(237, 53, 0, 0.4);
            border: 2px solid rgba(255, 255, 255, 0.2);
          }
          .logo-text {
            font-size: 48px;
            font-weight: 900;
            letter-spacing: -1px;
            line-height: 1;
          }
          .logo-sub {
            font-size: 12px;
            font-weight: 800;
            letter-spacing: 2px;
            text-transform: uppercase;
            margin-top: 4px;
          }
          .card-badge {
            margin-top: 20px;
            background: rgba(255, 255, 255, 0.08);
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.15);
            padding: 10px 18px;
            border-radius: 12px;
            color: #ffffff;
            font-size: 13px;
            font-weight: 700;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <div class="circle-glow"></div>
        <div class="left-content">
          <div class="badge">Official Merchant App</div>
          <div class="title">Grow Your Business on <span class="highlight">1HandIndia</span></div>
          <div class="subtitle">Complete mobile command center for orders, inventory, B2B wholesale inquiries, and real-time bank payouts.</div>
          <div class="features">
            <div class="feat-item">✓ Live Order Tracking</div>
            <div class="feat-item">✓ Instant Bank Settlements</div>
            <div class="feat-item">✓ Wholesale B2B Hub</div>
          </div>
        </div>
        <div class="right-visual">
          <div class="logo-box">
            <div class="logo-text">1H</div>
            <div class="logo-sub">Seller</div>
          </div>
          <div class="card-badge">SELLER HUB PORTAL</div>
        </div>
      </body>
    </html>
  `;

  const bannerPage = await browser.newPage({
    viewport: { width: 1024, height: 500 },
    deviceScaleFactor: 1,
  });
  await bannerPage.setContent(featureGraphicHtml, { waitUntil: "networkidle" });
  const featureGraphicPath = path.resolve("apps/mobile-seller/playstore-assets/feature-graphic.png");
  await bannerPage.screenshot({ path: featureGraphicPath, type: "png" });
  console.log(`✓ Generated Feature Graphic: ${featureGraphicPath}`);

  await browser.close();
  console.log("All Play Store screenshots & feature graphics successfully generated!");
}


main().catch((err) => {
  console.error("Screenshot generation failed:", err);
  process.exit(1);
});
