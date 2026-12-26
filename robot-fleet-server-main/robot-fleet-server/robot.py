import socketio
import time
import os

SERVER_URL = os.environ.get("SERVER_URL", "").strip()
# ROBOT_ID accepts either the robot's human-friendly name (e.g. CuboBot-1) or DB ID
ROBOT_ID   = os.environ.get("ROBOT_ID", "").strip()
SECRET_KEY = os.environ.get("SECRET_KEY", "").strip()

if not SERVER_URL or not ROBOT_ID or not SECRET_KEY:
    print("❌ SERVER_URL, ROBOT_ID, and SECRET_KEY environment variables are required.")
    print("   Example:")
    print("   SERVER_URL=https://your-onomex-backend.com ROBOT_ID=<id> SECRET_KEY=<key> python robot.py")
    exit(1)

print(f"📡 Server : {SERVER_URL}")
print(f"🤖 Robot  : {ROBOT_ID}")

# ==========================

sio = socketio.Client()

# ---------------- SOCKET EVENTS ----------------

@sio.event
def connect():
    print("✅ Connected to Onomex backend")
    sio.emit("robot_connect", {"robotId": ROBOT_ID, "secretKey": SECRET_KEY})


@sio.event
def connect_error(data):
    print("❌ Connection Failed:", data)


@sio.event
def disconnect():
    print("⚠  Disconnected from server")


@sio.on("robot_connected")
def on_robot_connected(info):
    print(f"🤖 Authenticated: {info}")


@sio.on("auth_failed")
def auth_failed(msg):
    print("🚫 Auth Failed:", msg)
    sio.disconnect()


@sio.on("robot_control")
def on_control_command(command):
    print("🎮 Command:", command)
    # TODO: forward to Arduino / motor controller
    # arduino.write(json.dumps(command).encode())


@sio.on("robot_bill_response")
def on_bill_response(data):
    print("🧾 Bill Lookup Response:", data)
    # TODO: display tableNumber & items on robot screen for confirmation


@sio.on("robot_dispatch")
def on_dispatch(data):
    print("📦 Dispatch Received:", data)
    # TODO: navigate to data["stops"][0]["tableNumber"]


@sio.on("robot_delivery_started")
def on_delivery_started(data):
    print("🚀 Delivery Started:", data)
    # TODO: start navigating to data["stops"][0]["tableNumber"]


@sio.on("robot_delivery_cancelled")
def on_delivery_cancelled(data):
    print("🛑 Delivery Cancelled:", data)
    # TODO: halt navigation or return to kitchen/dock


@sio.on("robot_delivery_error")
def on_delivery_error(data):
    print("⚠  Delivery Error:", data)


@sio.on("robot_stop_confirmed")
def on_stop_confirmed(data):
    print("✅ Stop Confirmed:", data)


@sio.on("robot_return_confirmed")
def on_return_confirmed(data):
    print("🏠 Return to Dock Confirmed:", data)


# ---------------- ROBOT HELPERS ----------------

def send_telemetry(battery, x, y, speed, status=None):
    data = {
        "battery": battery,
        "location": {"x": x, "y": y},
        "speed": speed,
    }
    if status:
        data["status"] = status
    sio.emit("robot_telemetry", {"robotId": ROBOT_ID, "data": data})


def lookup_bill(bill_number):
    """Look up table number and order details from a printed bill number."""
    sio.emit("robot_lookup_bill", {"billNumber": str(bill_number)})


def start_delivery(bill_number, cabinets=None):
    """Start a delivery for a Ready order identified by bill number."""
    payload = {"billNumber": str(bill_number)}
    if cabinets:
        payload["cabinets"] = cabinets
    sio.emit("robot_start_delivery", payload)


def confirm_stop_delivered(delivery_id=None, stop_index=0, order_id=None, bill_number=None):
    """Call when customer picks up the order at the table."""
    payload = {}
    if delivery_id is not None:
        payload["deliveryId"] = delivery_id
    if stop_index is not None:
        payload["stopIndex"] = stop_index
    if order_id is not None:
        payload["orderId"] = order_id
    if bill_number is not None:
        payload["billNumber"] = str(bill_number)
    sio.emit("robot_stop_delivered", payload)


def complete_return():
    """Call once the robot arrives back at the kitchen/charging dock."""
    sio.emit("robot_return_complete", {})


# ---------------- MAIN ----------------

def main():
    while True:
        try:
            print(f"🔌 Connecting to {SERVER_URL} ...")
            sio.connect(SERVER_URL, transports=["websocket"])
            break
        except socketio.exceptions.ConnectionError as e:
            print(f"❌ Connection error: {e}")
            print("👉 Is onomex_backend running? Are ROBOT_ID and SECRET_KEY valid in PostgreSQL?")
            print("⏳ Retrying in 3s...\n")
            time.sleep(3)
        except Exception as e:
            print(f"❌ Unexpected error: {e}")
            print("⏳ Retrying in 3s...\n")
            time.sleep(3)

    print("✅ Robot online — sending telemetry every 1s\n")

    while True:
        # Replace with real sensor readings from hardware
        send_telemetry(battery=92, x=5.4, y=-2.1, speed=0.4)
        time.sleep(1)


if __name__ == "__main__":
    main()
